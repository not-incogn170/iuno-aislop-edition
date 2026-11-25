// /st: turns a picture, video or GIF into a sticker. /sts: the same, but the sticker plays a sound.
// /toimg: turns a sticker back into an image
const { makeSticker, makeAudioSticker, stickerToImage, MAX_VIDEO_SECONDS, MAX_AUDIO_SECONDS } = require('../../lib/sticker');
const log = require('../../lib/log')('sticker');
const { t } = require('../text');
const { downloadMedia } = require('../media');
const { MessageMedia } = require('../send');
const { findStickerSource, findQuotedSticker, findQuotedAudio } = require('../messages');

module.exports = {
  async st(msg) {
    const source = findStickerSource(msg.raw);
    if (!source) return msg.reply(t('sticker_usage'));
    if (source.type === 'video' && (source.node.seconds || 0) > MAX_VIDEO_SECONDS) {
      return msg.reply(t('sticker_too_long', { max: MAX_VIDEO_SECONDS }));
    }
    await msg.reply(t('sticker_working'));

    let input;
    try {
      input = await downloadMedia(source);
    } catch (e) {
      log.error('could not download the media:', e.message);
      return msg.reply(t('sticker_download_fail'));
    }

    try {
      const webp = await makeSticker(input, { animated: source.animated });
      await msg.reply(new MessageMedia('image/webp', webp.toString('base64')), { asSticker: true });
    } catch (e) {
      if (e.tooBig) return msg.reply(t('sticker_too_big'));
      if (e.notReady) return msg.reply(t('sticker_not_ready'));
      log.error('sticker failed:', e.stack || e.message);
      await msg.reply(t('sticker_fail'));
    }
  },

  // Sticker with sound: a video that has sound, or a picture sent with the command while replying to an audio/voice note
  async sts(msg) {
    const visual = findStickerSource(msg.raw);
    const audio = findQuotedAudio(msg.raw);
    if (!visual && !audio) return msg.reply(t('sts_usage', { seconds: MAX_AUDIO_SECONDS }));
    if (!visual) return msg.reply(t('sts_need_picture'));
    if (visual.type === 'image' && !audio) return msg.reply(t('sts_need_audio'));
    if (visual.type === 'video' && (visual.node.seconds || 0) > MAX_VIDEO_SECONDS) {
      return msg.reply(t('sticker_too_long', { max: MAX_VIDEO_SECONDS }));
    }
    await msg.reply(t('sticker_working'));

    let visualBuf;
    let audioBuf;
    try {
      visualBuf = await downloadMedia(visual);
      audioBuf = audio ? await downloadMedia(audio) : undefined;
    } catch (e) {
      log.error('could not download the media:', e.message);
      return msg.reply(t('sticker_download_fail'));
    }

    try {
      const pack = await makeAudioSticker(visualBuf, { audio: audioBuf });
      await msg.replyAudioSticker(pack);
    } catch (e) {
      if (e.noAudio) return msg.reply(t('sts_no_audio'));
      if (e.tooBig) return msg.reply(t('sticker_too_big'));
      if (e.notReady) return msg.reply(t('sticker_not_ready'));
      log.error('audio sticker failed:', e.stack || e.message);
      await msg.reply(t('sts_fail'));
    }
  },

  async toimg(msg) {
    const source = findQuotedSticker(msg.raw);
    if (!source) return msg.reply(t('toimg_usage'));
    if (source.animated) return msg.reply(t('toimg_animated'));
    await msg.reply(t('toimg_working'));

    let input;
    try {
      input = await downloadMedia(source);
    } catch (e) {
      log.error('could not download the sticker:', e.message);
      return msg.reply(t('sticker_download_fail'));
    }

    try {
      const png = await stickerToImage(input);
      await msg.reply(new MessageMedia('image/png', png.toString('base64')));
    } catch (e) {
      if (e.tooBig) return msg.reply(t('sticker_too_big'));
      if (e.notReady) return msg.reply(t('sticker_not_ready'));
      log.error('toimg failed:', e.stack || e.message);
      await msg.reply(t('toimg_fail'));
    }
  },
};
