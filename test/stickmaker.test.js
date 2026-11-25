// makeSticker / makeAudioSticker / sendAudioSticker against a stand-in for @boruto_vk7/stickengine v4
// (the real package needs npm install). Checks how the bot talks to the engine and handles what comes back.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

const webp = (n) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'), Buffer.alloc(n)]);
const ogg = Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(200)]);
const calls = [];
let next = {};

class FakeEngine {
  static async create(input, options) {
    calls.push({ method: 'create', input, options });
    return { buffer: next.buffer || webp(2000), animated: !!next.animated, warnings: next.warnings || [] };
  }
  static async toStickerAudio(input, options) {
    calls.push({ method: 'toStickerAudio', input, options });
    return { buffer: ogg, seconds: 7, mime: 'audio/ogg; codecs=opus', bitrate: 64 };
  }
  static async createAudioSticker(visual, options) {
    calls.push({ method: 'createAudioSticker', visual, options });
    if (next.error) throw new Error(next.error);
    return { sticker: next.buffer || webp(3000), audio: ogg, seconds: 7.4, animated: !!next.animated, audioMime: 'audio/ogg; codecs=opus', warnings: [] };
  }
}
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === '@boruto_vk7/stickengine') return { default: FakeEngine };
  return load.call(this, request, ...rest);
};
const { makeSticker, makeAudioSticker } = require('../lib/sticker');
const reset = (over = {}) => { calls.length = 0; next = over; };
const input = Buffer.alloc(100, 1);

test('makeSticker: passes the pack name and limits to the engine and returns its WebP', async () => {
  reset();
  const out = await makeSticker(input, { animated: false });
  assert.strictEqual(out.toString('latin1', 8, 12), 'WEBP');
  assert.strictEqual(calls[0].input, input);
  assert.strictEqual(calls[0].options.packname, 'Iuno Scraper');
  assert.strictEqual(calls[0].options.maxDuration, 6);
  assert.strictEqual(calls[0].options.silent, true);
});

test('makeSticker: an animated sticker over the size limit is refused, other output is checked', async () => {
  reset({ animated: true, buffer: webp(1_000_000) });
  await assert.rejects(makeSticker(input, { animated: true }), { tooBig: true });
  reset({ buffer: Buffer.from('not a webp at all, really') });
  await assert.rejects(makeSticker(input, { animated: false }), /not a WebP/);
  await assert.rejects(makeSticker(Buffer.alloc(26 * 1024 * 1024), { animated: false }), { tooBig: true });
});

test('makeAudioSticker: video with sound uses its own track', async () => {
  reset({ animated: true });
  const pack = await makeAudioSticker(input);
  assert.deepStrictEqual(calls.map((c) => c.method), ['createAudioSticker']);
  assert.strictEqual(calls[0].options.audioSeconds, 10);
  assert.strictEqual(calls[0].options.audio, undefined);
  assert.deepStrictEqual([pack.animated, pack.seconds, pack.audioMime], [true, 7.4, 'audio/ogg; codecs=opus']);
});

test('makeAudioSticker: a separate audio file is converted first, then paired with the picture', async () => {
  reset();
  const voice = Buffer.alloc(50, 2);
  await makeAudioSticker(input, { audio: voice });
  assert.deepStrictEqual(calls.map((c) => c.method), ['toStickerAudio', 'createAudioSticker']);
  assert.strictEqual(calls[0].input, voice);
  assert.strictEqual(calls[1].options.audio, ogg);
});

test('makeAudioSticker: a video without sound becomes .noAudio, other failures pass through', async () => {
  reset({ error: 'The video input has no audio track' });
  await assert.rejects(makeAudioSticker(input), { noAudio: true });
  reset({ error: 'ffmpeg exploded' });
  await assert.rejects(makeAudioSticker(input), (e) => !e.noAudio && /exploded/.test(e.message));
});

test('sendAudioSticker: uploads both media and relays one sticker message that carries the audio', async () => {
  const antiban = require('../lib/antiban');
  antiban.cfg.enabled = false;
  const state = require('../bot/state');
  const relayed = [];
  state.sock = { user: { id: '1@s.whatsapp.net' }, waUploadToServer: () => {}, relayMessage: async (jid, message, opts) => relayed.push({ jid, message, opts }) };
  state.baileys = {
    prepareWAMessageMedia: async (content) => (content.sticker ? { stickerMessage: { url: 'sticker-url' } } : { audioMessage: { url: 'audio-url', mimetype: content.mimetype } }),
    generateWAMessageFromContent: (jid, content, options) => ({ key: { id: 'ID1' }, message: content, options }),
  };
  const { sendAudioSticker } = require('../bot/send');
  const quoted = { key: { id: 'Q' } };
  await sendAudioSticker('2@s.whatsapp.net', { sticker: webp(10), audio: ogg, seconds: 7.4, audioMime: 'audio/ogg; codecs=opus' }, quoted);

  assert.strictEqual(relayed.length, 1);
  const sticker = relayed[0].message.stickerMessage;
  assert.strictEqual(sticker.url, 'sticker-url');
  assert.deepStrictEqual(sticker.audioMessage, { url: 'audio-url', mimetype: 'audio/ogg; codecs=opus', seconds: 7, ptt: false });
  assert.strictEqual(relayed[0].opts.messageId, 'ID1');
});
