const { makeSticker, makeAudioSticker, stickerToImage, MAX_VIDEO_SECONDS, MAX_AUDIO_SECONDS } = require('../../lib/sticker');
const { renderBrat, MAX_CHARS } = require('../../lib/brat');
const log = require('../../lib/log')('sticker');
const { t } = require('../text');
const { downloadMedia } = require('../media');
const { MessageMedia } = require('../send');
const { findStickerSource, findQuotedSticker, findQuotedAudio, quotedText } = require('../messages');
const { PREFIX } = require('../config');

module.exports = {
  async brat(msg) {
    // taken from the whole message, not args, so that line breaks are kept
    const typed = msg.body.slice(PREFIX.length).trim().replace(/^\S+/, '').trim();
    const text = typed || quotedText(msg.raw).trim();
    if (!text) return msg.reply(t('brat_usage'));
    if (Array.from(text).length > MAX_CHARS) return msg.reply(t('brat_too_long', { max: MAX_CHARS }));
    await msg.status(t('sticker_working'));

    try {
      const webp = await makeSticker(await renderBrat(text), { animated: false });
      await msg.reply(new MessageMedia('image/webp', webp.toString('base64')), { asSticker: true });
    } catch (e) {
      if (e.notReady) return msg.fail(t('sticker_not_ready'));
      log.error('brat failed:', e.stack || e.message);
      await msg.fail(t('sticker_fail'));
    }
  },

  async st(msg) {
    const source = findStickerSource(msg.raw);
    if (!source) return msg.reply(t('sticker_usage'));
    if (source.type === 'video' && (source.node.seconds || 0) > MAX_VIDEO_SECONDS) {
      return msg.reply(t('sticker_too_long', { max: MAX_VIDEO_SECONDS }));
    }
    await msg.status(t('sticker_working'));

    let input;
    try {
      input = await downloadMedia(source);
    } catch (e) {
      log.error('could not download the media:', e.message);
      return msg.fail(t('sticker_download_fail'));
    }

    try {
      const webp = await makeSticker(input, { animated: source.animated });
      await msg.reply(new MessageMedia('image/webp', webp.toString('base64')), { asSticker: true });
    } catch (e) {
      if (e.tooBig) return msg.fail(t('sticker_too_big'));
      if (e.notReady) return msg.fail(t('sticker_not_ready'));
      log.error('sticker failed:', e.stack || e.message);
      await msg.fail(t('sticker_fail'));
    }
  },

  async sts(msg) {
    const visual = findStickerSource(msg.raw);
    const audio = findQuotedAudio(msg.raw);
    if (!visual && !audio) return msg.reply(t('sts_usage', { seconds: MAX_AUDIO_SECONDS }));
    if (!visual) return msg.reply(t('sts_need_picture'));
    if (visual.type === 'image' && !audio) return msg.reply(t('sts_need_audio'));
    if (visual.type === 'video' && (visual.node.seconds || 0) > MAX_VIDEO_SECONDS) {
      return msg.reply(t('sticker_too_long', { max: MAX_VIDEO_SECONDS }));
    }
    await msg.status(t('sticker_working'));

    let visualBuf;
    let audioBuf;
    try {
      visualBuf = await downloadMedia(visual);
      audioBuf = audio ? await downloadMedia(audio) : undefined;
    } catch (e) {
      log.error('could not download the media:', e.message);
      return msg.fail(t('sticker_download_fail'));
    }

    try {
      const pack = await makeAudioSticker(visualBuf, { audio: audioBuf });
      await msg.replyAudioSticker(pack);
    } catch (e) {
      if (e.noAudio) return msg.fail(t('sts_no_audio'));
      if (e.tooBig) return msg.fail(t('sticker_too_big'));
      if (e.notReady) return msg.fail(t('sticker_not_ready'));
      log.error('audio sticker failed:', e.stack || e.message);
      await msg.fail(t('sts_fail'));
    }
  },

  async toimg(msg) {
    const source = findQuotedSticker(msg.raw);
    if (!source) return msg.reply(t('toimg_usage'));
    if (source.animated) return msg.reply(t('toimg_animated'));
    await msg.status(t('toimg_working'));

    let input;
    try {
      input = await downloadMedia(source);
    } catch (e) {
      log.error('could not download the sticker:', e.message);
      return msg.fail(t('sticker_download_fail'));
    }

    try {
      const png = await stickerToImage(input);
      await msg.reply(new MessageMedia('image/png', png.toString('base64')));
    } catch (e) {
      if (e.tooBig) return msg.fail(t('sticker_too_big'));
      if (e.notReady) return msg.fail(t('sticker_not_ready'));
      log.error('toimg failed:', e.stack || e.message);
      await msg.fail(t('toimg_fail'));
    }
  },
};
