const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { loadPackage, memo, loadFfmpeg, notReady, run } = require('./deps');
const { fail } = require('./errors');
const { sniff } = require('./media');
const log = require('./log')('sticker');

const PACKAGE = '@boruto_vk7/stickengine';
const PACK_NAME = 'Iuno Scraper';
const PACK_AUTHOR = 'Incogn170Dev';
const MAX_VIDEO_SECONDS = 10;
const MAX_ANIMATED_SECONDS = 10;
const MAX_AUDIO_SECONDS = 10;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_ANIMATED_BYTES = 950 * 1024;

const engineOptions = () => ({
  packname: PACK_NAME,
  author: PACK_AUTHOR,
  metadata: { pack: PACK_NAME, author: PACK_AUTHOR },
  fps: 15,
  maxDuration: MAX_ANIMATED_SECONDS,
  maxSize: MAX_ANIMATED_BYTES,
  silent: true,
});

const QUALITY_STEPS = [90, 75, 60, 45, 30, 15];
const ANIMATED_INPUTS = ['gif', 'mp4', 'mov', 'matroska', 'avi', 'flv'];

const isAnimatedWebp = (buf) => sniff(buf) === 'webp' && buf.subarray(0, 64).includes('ANIM');

// Adds the sticker pack name and author as a WebP EXIF chunk.
function addPackExif(webp, width, height) {
  const json = Buffer.from(JSON.stringify({ 'sticker-pack-id': 'iuno', 'sticker-pack-name': PACK_NAME, 'sticker-pack-publisher': PACK_AUTHOR, emojis: [''] }));
  const header = Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x41, 0x57, 7, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
  header.writeUInt32LE(json.length, 14);
  const chunk = (name, data) => {
    const head = Buffer.alloc(8);
    head.write(name, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };

  let body = webp.subarray(12);
  let vp8x;
  if (body.toString('latin1', 0, 4) === 'VP8X') {
    vp8x = Buffer.from(body.subarray(8, 18));
    body = body.subarray(18);
  } else {
    vp8x = Buffer.alloc(10);
    if (body.toString('latin1', 0, 4) === 'VP8L' && body[12] & 0x10) vp8x[0] |= 0x10;
    vp8x.writeUIntLE(width - 1, 4, 3);
    vp8x.writeUIntLE(height - 1, 7, 3);
  }
  vp8x[0] |= 0x08;

  const content = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), body, chunk('EXIF', Buffer.concat([header, json]))]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'latin1');
  riff.writeUInt32LE(content.length, 4);
  return Buffer.concat([riff, content]);
}

// WebP at the source's own width and height: no resize, crop or padding.
// Only the compression quality drops when the file is too large.
async function renderWebp(input, animated) {
  const ffmpeg = await loadFfmpeg();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iuno-sticker-'));
  const src = path.join(dir, 'in.bin');
  const dest = path.join(dir, 'out.webp');
  try {
    await fs.writeFile(src, input);
    const motion = animated
      ? ['-t', String(MAX_ANIMATED_SECONDS), '-vf', 'fps=15', '-c:v', 'libwebp_anim', '-loop', '0']
      : ['-frames:v', '1', '-c:v', 'libwebp'];
    const png = path.join(dir, 'size.png');
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-frames:v', '1', png]);
    const head = await fs.readFile(png);
    for (const quality of QUALITY_STEPS) {
      await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-an', ...motion, '-pix_fmt', 'yuva420p', '-quality', String(quality), dest]);
      const webp = await fs.readFile(dest);
      const out = addPackExif(webp, head.readUInt32BE(16), head.readUInt32BE(20));
      if (out.length <= MAX_ANIMATED_BYTES) return out;
    }
    throw fail('tooBig');
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const loadEngine = memo(async () => {
  const mod = await loadPackage(PACKAGE);
  const Engine = [mod, mod?.default, mod?.default?.default, mod?.StickEngine].find((x) => x && typeof x.create === 'function');
  if (!Engine) throw notReady(`${PACKAGE} has no StickEngine export`);
  return Engine;
});

const prepare = () => Promise.all([loadFfmpeg(), loadEngine()]);

const logWarnings = (what, warnings) => warnings?.length && log.warn(`${what}: ${warnings.join('; ')}`);

async function makeSticker(input, { animated }) {
  if (input.length > MAX_INPUT_BYTES) throw fail('tooBig');
  // ffmpeg can't reliably decode animated WebP, so the engine still handles it (512x512)
  if (isAnimatedWebp(input)) {
    const Engine = await loadEngine();
    const result = await Engine.create(input, engineOptions());
    logWarnings('sticker', result.warnings);
    if (result.buffer.length > MAX_ANIMATED_BYTES) throw fail('tooBig');
    return result.buffer;
  }
  return renderWebp(input, animated || ANIMATED_INPUTS.includes(sniff(input)));
}

async function makeAudioSticker(visual, { audio } = {}) {
  if (visual.length > MAX_INPUT_BYTES || (audio && audio.length > MAX_INPUT_BYTES)) throw fail('tooBig');
  const Engine = await loadEngine();

  const options = { ...engineOptions(), audioSeconds: MAX_AUDIO_SECONDS };
  if (audio) {
    options.audio = (await Engine.toStickerAudio(audio, { seconds: MAX_AUDIO_SECONDS })).buffer;
  }

  let pack;
  try {
    pack = await Engine.createAudioSticker(visual, options);
  } catch (e) {
    if (/audio (track|stream)|no audio|without (an )?audio|sem (áudio|audio|trilha)/i.test(e.message)) throw fail('noAudio', e.message);
    throw e;
  }
  logWarnings('audio sticker', pack.warnings);
  if (!isAnimatedWebp(visual)) pack = { ...pack, sticker: await makeSticker(visual, { animated: pack.animated }) };

  if (sniff(pack.sticker) !== 'webp' || sniff(pack.audio) !== 'ogg') throw new Error('StickEngine returned the wrong media types');
  if (pack.animated && pack.sticker.length > MAX_ANIMATED_BYTES) throw fail('tooBig');
  return { sticker: pack.sticker, audio: pack.audio, seconds: pack.seconds, animated: pack.animated, audioMime: pack.audioMime || 'audio/ogg; codecs=opus' };
}

async function stickerToImage(input) {
  if (input.length > MAX_INPUT_BYTES) throw fail('tooBig');
  const ffmpeg = await loadFfmpeg();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iuno-toimg-'));
  const src = path.join(dir, 'in.webp');
  const dest = path.join(dir, 'out.png');
  try {
    await fs.writeFile(src, input);
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-frames:v', '1', dest]);
    return await fs.readFile(dest);
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { makeSticker, makeAudioSticker, stickerToImage, prepare, MAX_VIDEO_SECONDS, MAX_AUDIO_SECONDS };
