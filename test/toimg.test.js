// Offline test for /toimg: a static WebP sticker comes back as a PNG (needs ffmpeg on the system).
const test = require('node:test');
const assert = require('node:assert');
const { works } = require('../lib/deps');
const { stickerToImage } = require('../lib/sticker');

const WEBP = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvH8AHEAcQ/Y8CBiKi/wEA', 'base64'); // 32x32 still sticker

test('stickerToImage: static WebP becomes a PNG', async (t) => {
  if (!(await works('ffmpeg'))) return t.skip('ffmpeg is not installed');
  const png = await stickerToImage(WEBP);
  assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');
});

test('stickerToImage: oversized input is rejected as tooBig', async () => {
  await assert.rejects(stickerToImage(Buffer.alloc(26 * 1024 * 1024)), { tooBig: true });
});
