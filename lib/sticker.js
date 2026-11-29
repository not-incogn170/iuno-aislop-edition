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
  const Engine = await loadEngine();
  const result = await Engine.create(input, engineOptions());
  logWarnings('sticker', result.warnings);
  if (sniff(result.buffer) !== 'webp') throw new Error('StickEngine output is not a WebP');
  if ((animated || result.animated) && result.buffer.length > MAX_ANIMATED_BYTES) throw fail('tooBig');
  return result.buffer;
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
