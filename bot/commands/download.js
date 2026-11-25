// Media downloads: /dl video, /mp3 audio, /dlink links to the original
const { download, getLinks, isSupported, MAX_MINUTES, MAX_BYTES } = require('../../lib/downloader');
const log = require('../../lib/log')('download');
const { t } = require('../text');
const { MessageMedia } = require('../send');
const { findUrl } = require('../messages');

const MAX_MB = MAX_BYTES / 1024 / 1024;
const INLINE_VIDEO_BYTES = 16 * 1024 * 1024; // WhatsApp plays larger videos unreliably, so they go as a file

// Replies for the downloader's known problems. Returns false for any other error.
async function replyKnownError(msg, e) {
  if (e.busy) await msg.reply(t('dl_busy'));
  else if (e.tooBig) await msg.reply(t('dl_too_big', { max_mb: MAX_MB }));
  else if (e.botCheck) await msg.reply(t('dl_bot_check'));
  else if (e.unavailable) await msg.reply(t('dl_unavailable', { max_min: MAX_MINUTES, max_mb: MAX_MB }));
  else if (e.notReady) await msg.reply(t('dl_not_ready'));
  else if (e.badMedia) await msg.reply(t('dl_bad_media'));
  else if (e.timeout) await msg.reply(t('dl_timeout'));
  else if (e.rateLimited) await msg.reply(t('dl_rate_limited'));
  else return false;
  return true;
}

// Shared by all three commands: find and check the link, run `work`, handle errors
async function withUrl(msg, args, { usage, working, work }) {
  const url = findUrl(msg.raw, args.join(' '));
  if (!url) return msg.reply(t(usage));
  if (!isSupported(url)) return msg.reply(t('dl_unsupported'));

  await msg.reply(t(working));
  try {
    await work(url);
  } catch (e) {
    if (await replyKnownError(msg, e)) return;
    log.error(`failed for ${url}:`, e.stderr || e.stack || e.message);
    await msg.reply(t('dl_fail'));
  }
}

const sendFile = (kind) => (msg, args) =>
  withUrl(msg, args, {
    usage: 'dl_usage',
    working: 'dl_working',
    async work(url) {
      const { buf, mimetype, filename, type } = await download(url, kind);
      const asFile = type === 'video' && buf.length > INLINE_VIDEO_BYTES;
      await msg.reply(new MessageMedia(mimetype, buf.toString('base64'), filename), { sendMediaAsDocument: asFile });
    },
  });

module.exports = {
  dl: sendFile('video'),
  mp3: sendFile('audio'),

  // Links to the original (full resolution) media instead of a file
  dlink: (msg, args) =>
    withUrl(msg, args, {
      usage: 'dlink_usage',
      working: 'dlink_working',
      async work(url) {
        const { title, items } = await getLinks(url);
        const list = items.map((i) => t('dlink_item', { label: i.label, url: i.url })).join('\n\n');
        await msg.reply(t('dlink_result', { title: title ? `${title}\n\n` : '', list }));
      },
    }),
};
