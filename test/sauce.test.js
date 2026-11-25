// Offline tests for /sauce: trace.moe and SauceNAO replies are faked, frame extraction uses the real ffmpeg.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

const calls = [];
let respond = () => ({ status: 200, data: {} });
const fakeAxios = {
  post: async (url, body, cfg) => { calls.push({ url, body, cfg }); return respond(url); },
  get: async () => ({ data: Buffer.from('clip') }),
};
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'axios' ? fakeAxios : realLoad.call(this, req, ...rest); };
const sauce = require('../lib/sauce');
const { works } = require('../lib/deps');

const TINY_WEBP = Buffer.from('UklGRiQAAABXRUJQVlA4TBcAAAAvP8ALAAdQjyLXo/8BICH8Xy9G9D/1AwA=', 'base64'); // 64x48 still image

test('traceMoe: parses matches, flags weak ones, sends the key header', async () => {
  process.env.TRACEMOE_API_KEY = 'k123';
  respond = () => ({
    status: 200,
    data: { error: '', result: [
      { anilist: { id: 1, idMal: 2, title: { english: 'Show', romaji: 'Shou', native: 'ショー' }, isAdult: false }, episode: 5, from: 125.4, similarity: 0.95, video: 'https://x/v.mp4' },
      { anilist: { id: 3, title: { romaji: 'Other' }, isAdult: true }, episode: null, from: 5, similarity: 0.83 },
      { anilist: { id: 4, title: { romaji: 'Junk' } }, from: 1, similarity: 0.5 },
    ] },
  });
  const r = await sauce.traceMoe(Buffer.from('jpg'));
  assert.strictEqual(r.length, 2); // 0.5 dropped
  assert.deepStrictEqual([r[0].title, r[0].at, r[0].reliable, r[0].malId], ['Show', '2:05', true, 2]);
  assert.deepStrictEqual([r[1].reliable, r[1].adult, r[1].episode], [false, true, null]);
  assert.strictEqual(calls.at(-1).cfg.headers['x-trace-key'], 'k123');
  assert.strictEqual(calls.at(-1).cfg.headers['Content-Type'], 'image/jpeg');
  delete process.env.TRACEMOE_API_KEY;
});

test('traceMoe: rate limit, bad image and server errors map to flags', async () => {
  respond = () => ({ status: 429, data: {} });
  await assert.rejects(sauce.traceMoe(Buffer.from('x')), { busy: true });
  respond = () => ({ status: 400, data: { error: 'Invalid image' } });
  await assert.rejects(sauce.traceMoe(Buffer.from('x')), { badImage: true });
  respond = () => ({ status: 200, data: { error: 'Search queue is full' } });
  await assert.rejects(sauce.traceMoe(Buffer.from('x')), { sourceDown: true });
});

test('sauceNao: needs a key, parses and filters results, marks adult indexes', async () => {
  delete process.env.SAUCENAO_API_KEY;
  await assert.rejects(sauce.sauceNao(Buffer.from('x')), { notConfigured: true });
  process.env.SAUCENAO_API_KEY = 'abc';
  respond = () => ({
    status: 200,
    data: { header: { status: 0 }, results: [
      { header: { similarity: '92.4', index_id: 37, index_name: 'Index #37: MangaDex - 1.jpg' }, data: { title: 'A Manga', part: 'Ch. 3', ext_urls: ['https://mangadex.org/title/x'], author: 'Someone' } },
      { header: { similarity: '88.1', index_id: 18, index_name: 'Index #18: H-Misc (nH) - 2.jpg' }, data: { eng_name: 'Doujin', creator: ['C1', 'C2'], ext_urls: ['https://nhentai.net/g/1'] } },
      { header: { similarity: '40', index_id: 5, index_name: 'Index #5: Pixiv' }, data: { title: 'Low' } },
    ] },
  });
  const r = await sauce.sauceNao(Buffer.from('jpg'));
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual([r[0].site, r[0].part, r[0].adult, r[0].similarity], ['MangaDex', 'Ch. 3', false, 92.4]);
  assert.deepStrictEqual([r[1].adult, r[1].creator], [true, 'C1, C2']);
  assert.strictEqual(calls.at(-1).cfg.params.api_key, 'abc');
  delete process.env.SAUCENAO_API_KEY;
});

test('isBlockedResult: minor-related titles are always blocked', () => {
  assert.strictEqual(sauce.isBlockedResult({ title: 'Some Loli Story', creator: '' }), true);
  assert.strictEqual(sauce.isBlockedResult({ title: 'Cooking Show', creator: 'Someone' }), false);
});

test('toJpeg: turns a sticker-style WebP into a JPEG, rejects oversized input', async (t) => {
  if (!(await works('ffmpeg'))) return t.skip('ffmpeg is not installed');
  const jpg = await sauce.toJpeg(TINY_WEBP);
  assert.deepStrictEqual([jpg[0], jpg[1]], [0xff, 0xd8]);
  await assert.rejects(sauce.toJpeg(Buffer.alloc(26 * 1024 * 1024)), { tooBig: true });
});

test('toJpeg: takes the first frame of a video', async (t) => {
  if (!(await works('ffmpeg'))) return t.skip('ffmpeg is not installed');
  const { execFileSync } = require('child_process');
  const os = require('os'), path = require('path'), fs = require('fs');
  const file = path.join(os.tmpdir(), `iuno-test-${process.pid}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=1280x720:r=5', '-pix_fmt', 'yuv420p', file]);
  const jpg = await sauce.toJpeg(fs.readFileSync(file));
  fs.rmSync(file, { force: true });
  assert.deepStrictEqual([jpg[0], jpg[1]], [0xff, 0xd8]);
});
