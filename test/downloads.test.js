// Offline tests for /dl and /dlink: format checks, conversion to WhatsApp-safe files, link picking.
// Conversion tests need ffmpeg on the system and are skipped without it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { works, run } = require('../lib/deps');
const { sniff, parseInfo, videoPlan, prepareMedia } = require('../lib/media');
const { linksFromInfo } = require('../lib/links');

const pad = (head, n = 64) => Buffer.concat([Buffer.from(head, 'latin1'), Buffer.alloc(n)]);

test('sniff: recognizes formats by their first bytes', () => {
  assert.strictEqual(sniff(pad('\xFF\xD8\xFF\xE0')), 'jpeg');
  assert.strictEqual(sniff(pad('\x89PNG\r\n\x1a\n')), 'png');
  assert.strictEqual(sniff(pad('RIFF\0\0\0\0WEBP')), 'webp');
  assert.strictEqual(sniff(pad('\x1A\x45\xDF\xA3')), 'matroska');
  assert.strictEqual(sniff(pad('\0\0\0\x20ftypisom')), 'mp4');
  assert.strictEqual(sniff(pad('\0\0\0\x20ftypM4A ')), 'm4a');
  assert.strictEqual(sniff(pad('\0\0\0\x20ftypavif')), 'heif');
  assert.strictEqual(sniff(pad('ID3\x04')), 'mp3');
  assert.strictEqual(sniff(pad('\xFF\xFB\x90\x00')), 'mp3');
  assert.strictEqual(sniff(pad('\xFF\xF1\x50\x80')), 'aac');
  assert.strictEqual(sniff(pad('<!DOCTYPE html>')), 'text');
  assert.strictEqual(sniff(pad('{"error":"expired"}')), 'text');
  assert.strictEqual(sniff(Buffer.alloc(4)), 'unknown');
});

test('parseInfo: reads codecs from ffmpeg output and ignores cover art', () => {
  const video = `Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1280x720, 30 fps
    Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo`;
  assert.deepStrictEqual(parseInfo(video), { video: 'h264', audio: 'aac', yuv420: true, height: 720 });
  const mp3 = `Stream #0:0: Audio: mp3, 44100 Hz
    Stream #0:1: Video: mjpeg, yuvj420p, 500x500 (attached pic)`;
  assert.strictEqual(parseInfo(mp3).video, null);
  assert.strictEqual(parseInfo(mp3).audio, 'mp3');
});

test('videoPlan: only converts what WhatsApp cannot play', () => {
  const h264 = { video: 'h264', audio: 'aac', yuv420: true, height: 720 };
  assert.strictEqual(videoPlan('mp4', h264), 'keep');
  assert.strictEqual(videoPlan('mp4', { ...h264, audio: null }), 'keep');
  assert.strictEqual(videoPlan('matroska', h264), 'remux');
  assert.strictEqual(videoPlan('mp4', { ...h264, audio: 'opus' }), 'remux');
  assert.strictEqual(videoPlan('matroska', { ...h264, video: 'vp9' }), 'transcode');
  assert.strictEqual(videoPlan('mp4', { ...h264, yuv420: false }), 'transcode');
});

test('prepareMedia: error pages and empty files are rejected', async () => {
  await assert.rejects(prepareMedia(Buffer.alloc(10), 'video'), { unavailable: true });
  await assert.rejects(prepareMedia(pad('<html>expired</html>', 2000), 'video'), { unavailable: true });
});

test('prepareMedia: JPEG and MP3 pass through untouched', async () => {
  const jpg = pad('\xFF\xD8\xFF\xE0', 2000);
  assert.strictEqual((await prepareMedia(jpg, 'video')).buf, jpg);
  assert.strictEqual((await prepareMedia(jpg, 'video')).type, 'image');
  const mp3 = pad('ID3\x04', 2000);
  const out = await prepareMedia(mp3, 'audio');
  assert.deepStrictEqual([out.buf === mp3, out.mimetype, out.type], [true, 'audio/mpeg', 'audio']);
  await assert.rejects(prepareMedia(pad('ID3\x04', 2000), 'audio', { maxBytes: 100 }), { tooBig: true });
});

test('prepareMedia: WebM/VP9 becomes MP4/H.264 and audio becomes MP3 (needs ffmpeg)', async (t) => {
  if (!(await works('ffmpeg'))) return t.skip('ffmpeg is not installed');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iuno-test-'));
  try {
    const webm = path.join(dir, 'in.webm');
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=1',
      '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', webm]);
    const video = await prepareMedia(fs.readFileSync(webm), 'video');
    assert.strictEqual(sniff(video.buf), 'mp4');
    assert.deepStrictEqual([video.type, video.mimetype, video.ext], ['video', 'video/mp4', '.mp4']);

    const m4a = path.join(dir, 'in.m4a');
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'aac', m4a]);
    const audio = await prepareMedia(fs.readFileSync(m4a), 'audio');
    assert.strictEqual(sniff(audio.buf), 'mp3');

    // a video asked for as audio, and audio asked for as video, are refused instead of sent broken
    await assert.rejects(prepareMedia(fs.readFileSync(m4a), 'video'), { badMedia: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const F = (o) => ({ url: `https://cdn.example/${o.id}`, protocol: 'https', ...o });

test('linksFromInfo: prefers MP4 H.264, marks other formats, skips playlists and storyboards', () => {
  const items = linksFromInfo({
    formats: [
      F({ id: 'sb', ext: 'mhtml', vcodec: 'none', acodec: 'none', format_note: 'storyboard' }),
      F({ id: 'hls', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'mp4a', height: 1080 }),
      F({ id: 'webm', ext: 'webm', vcodec: 'vp9', acodec: 'opus', height: 1080 }),
      F({ id: 'mp4', ext: 'mp4', vcodec: 'avc1.64001F', acodec: 'mp4a.40.2', height: 720, filesize: 5 * 1048576 }),
      F({ id: 'opus', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 160 }),
      F({ id: 'm4a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128 }),
    ],
  });
  assert.deepStrictEqual(items.map((i) => i.url.split('/').pop()), ['mp4', 'webm', 'm4a']);
  assert.match(items[0].label, /^Video \+ sound, 720p mp4 \(5\.0 MB\)$/);
  assert.match(items[1].label, /may not play in WhatsApp/);
});

test('linksFromInfo: photo posts and carousels', () => {
  assert.deepStrictEqual(linksFromInfo({ url: 'https://cdn.example/a.jpg', ext: 'jpg' }), [{ label: 'Image', url: 'https://cdn.example/a.jpg' }]);
  const items = linksFromInfo({ entries: [{ url: 'https://cdn.example/1.jpg', ext: 'jpg' }, { url: 'https://cdn.example/2.jpg', ext: 'jpg' }] });
  assert.deepStrictEqual(items.map((i) => i.label), ['#1 Image', '#2 Image']);
  assert.deepStrictEqual(linksFromInfo({ url: 'http://insecure.example/a.mp4', formats: [] }), []);
});
