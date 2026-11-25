// Makes downloaded media safe for WhatsApp: checks what the bytes really are (not what a server claimed)
// and converts anything WhatsApp cannot play (VP9/AV1/HEVC video, WebM/MKV, M4A/Opus audio, WebP/AVIF images)
// with ffmpeg. Knows nothing about WhatsApp itself or where the media came from.
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { loadFfmpeg } = require('./deps');
const { fail } = require('./errors');
const log = require('./log')('media');

const CONVERT_TIMEOUT_MS = 3 * 60 * 1000;
const MIN_BYTES = 1024; // anything smaller is an error page or an empty file
const MAX_HEIGHT = 720;

const MIME = { video: 'video/mp4', audio: 'audio/mpeg', image: 'image/jpeg', png: 'image/png' };

// ---------- what is it? ----------
// Looks at the first bytes. Returns a short name such as 'mp4', 'mp3', 'jpeg', 'matroska', 'text' or 'unknown'.
function sniff(buf) {
  if (!buf || buf.length < 12) return 'unknown';
  const head = buf.toString('latin1', 0, 12);
  if (head.startsWith('\xFF\xD8\xFF')) return 'jpeg';
  if (head.startsWith('\x89PNG')) return 'png';
  if (head.startsWith('GIF8')) return 'gif';
  if (head.startsWith('RIFF')) return { 'WEBP': 'webp', 'WAVE': 'wav', 'AVI ': 'avi' }[head.slice(8, 12)] || 'unknown';
  if (head.startsWith('OggS')) return 'ogg';
  if (head.startsWith('fLaC')) return 'flac';
  if (head.startsWith('FLV')) return 'flv';
  if (head.startsWith('\x1A\x45\xDF\xA3')) return 'matroska'; // WebM and MKV
  if (head.slice(4, 8) === 'ftyp') {
    const brand = head.slice(8, 12);
    if (['avif', 'avis', 'heic', 'heix', 'mif1', 'msf1'].includes(brand)) return 'heif';
    if (brand === 'M4A ' || brand === 'M4B ') return 'm4a';
    if (brand === 'qt  ') return 'mov';
    return 'mp4';
  }
  if (head.startsWith('ID3')) return 'mp3';
  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return 'aac'; // ADTS
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'mp3'; // MPEG audio frame
  if (/^\s*[<{]/.test(buf.toString('utf8', 0, 64))) return 'text'; // HTML or JSON error page
  return 'unknown';
}

// Reads ffmpeg's description of a file: { video: 'h264'|null, audio: 'aac'|null, yuv420: bool, height }
function parseInfo(text) {
  const videoLine = /Stream #[^\n]*Video: [^\n]*/.exec(text)?.[0] || '';
  const hasVideo = videoLine && !/attached pic/i.test(videoLine); // cover art inside an MP3 is not video
  return {
    video: hasVideo ? /Video: (\w+)/.exec(videoLine)?.[1] || 'unknown' : null,
    audio: /Stream #[^\n]*Audio: (\w+)/.exec(text)?.[1] || null,
    yuv420: /yuv420p/.test(videoLine),
    height: Number(/, \d{2,5}x(\d{2,5})/.exec(videoLine)?.[1]) || 0,
  };
}

// ---------- running ffmpeg ----------
// Resolves with ffmpeg's stderr; rejects when it fails or runs too long. `allowFail` is for `ffmpeg -i file`,
// which always exits with an error because it has no output file but still prints what it found.
function ffmpeg(bin, args, { allowFail = false, timeoutMs = CONVERT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, ['-hide_banner', '-nostdin', ...args]);
    let stderr = '';
    proc.stderr.on('data', (d) => (stderr = (stderr + d).slice(-20000)));
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.on('error', (e) => (clearTimeout(timer), reject(e)));
    proc.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(Object.assign(new Error('ffmpeg took too long'), { timeout: true }));
      if (code === 0 || allowFail) return resolve(stderr);
      reject(new Error(stderr.trim().split('\n').slice(-3).join(' | ') || `ffmpeg exit code ${code}`));
    });
  });
}

// ---------- converting ----------
const VIDEO_ARGS = [
  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
  '-vf', `scale=-2:'min(${MAX_HEIGHT},ih)'`,
];
const AUDIO_ARGS = ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'];

// What to do with a video, from what ffmpeg reports: 'keep', 'remux' (only the container or audio is wrong) or 'transcode'
function videoPlan(kind, info) {
  const h264 = info.video === 'h264' && info.yuv420 && info.height <= 1080;
  const audioOk = !info.audio || info.audio === 'aac';
  if (h264 && kind === 'mp4' && audioOk) return 'keep';
  return h264 ? 'remux' : 'transcode';
}

async function convert(bin, inputPath, outputPath, args) {
  try {
    await ffmpeg(bin, ['-y', '-loglevel', 'error', '-i', inputPath, ...args, outputPath]);
  } catch (e) {
    log.error('conversion failed:', e.message);
    throw e.timeout ? fail('timeout') : fail('badMedia');
  }
  return fs.readFile(outputPath);
}

// Returns WhatsApp-ready media for `buf`.
//   expect: 'video' | 'audio' (what the person asked for; a still image is accepted for 'video' because photo posts exist)
//   opts.maxBytes: size limit for the result (throws .tooBig)
// Result: { buf, mimetype, ext, type: 'video'|'audio'|'image' }
// Throws .unavailable (not media at all), .badMedia (cannot be converted), .tooBig, .timeout, .notReady (no ffmpeg).
async function prepareMedia(buf, expect, { maxBytes = Infinity } = {}) {
  if (!buf || buf.length < MIN_BYTES) throw fail('unavailable');
  const found = sniff(buf);
  if (found === 'text') throw fail('unavailable');

  const asIs = (type, ext, mimetype = MIME[type]) => {
    if (buf.length > maxBytes) throw fail('tooBig');
    return { buf, mimetype, ext, type };
  };

  // Images that need no work (also the quick path when ffmpeg is missing)
  if (expect === 'video' && found === 'jpeg') return asIs('image', '.jpg');
  if (expect === 'video' && found === 'png') return asIs('image', '.png', MIME.png);
  if (expect === 'audio' && found === 'mp3') return asIs('audio', '.mp3');

  const bin = await loadFfmpeg();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iuno-media-'));
  try {
    const input = path.join(dir, 'in.bin');
    await fs.writeFile(input, buf);
    const info = parseInfo(await ffmpeg(bin, ['-i', input], { allowFail: true, timeoutMs: 30000 }));

    let out;
    if (expect === 'audio') {
      if (!info.audio) throw fail('badMedia');
      out = { type: 'audio', ext: '.mp3', buf: await convert(bin, input, path.join(dir, 'out.mp3'), ['-vn', '-c:a', 'libmp3lame', '-q:a', '4']) };
    } else if (info.video && found === 'gif') {
      // WhatsApp shows GIFs as looping MP4s
      out = { type: 'video', ext: '.mp4', buf: await convert(bin, input, path.join(dir, 'out.mp4'), ['-an', ...VIDEO_ARGS, '-movflags', '+faststart']) };
    } else if (info.video && ['jpeg', 'png', 'webp', 'heif'].includes(found)) {
      // still images WhatsApp cannot show (WebP, AVIF/HEIC) become JPEG
      out = { type: 'image', ext: '.jpg', buf: await convert(bin, input, path.join(dir, 'out.jpg'), ['-frames:v', '1', '-q:v', '2']) };
    } else if (info.video) {
      const plan = videoPlan(found, info);
      if (plan === 'keep') return asIs('video', '.mp4');
      log.info(`video is ${info.video}/${info.audio || 'no audio'} in ${found}: ${plan}`);
      const args = plan === 'remux' ? ['-c:v', 'copy', ...AUDIO_ARGS] : [...VIDEO_ARGS, ...AUDIO_ARGS];
      out = { type: 'video', ext: '.mp4', buf: await convert(bin, input, path.join(dir, 'out.mp4'), [...args, '-movflags', '+faststart']) };
    } else {
      throw fail('badMedia');
    }

    if (out.buf.length < MIN_BYTES) throw fail('badMedia');
    if (out.buf.length > maxBytes) throw fail('tooBig');
    return { ...out, mimetype: MIME[out.type] };
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { prepareMedia, sniff, parseInfo, videoPlan, MIME };
