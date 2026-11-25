// /sauce (also /wait): finds where a picture comes from.
//   anime / hanime frame -> trace.moe (show, episode, timestamp)   manga / doujin panel -> SauceNAO (title, site, link)
// Adult results follow the same rules as /r34 (adult mode needed, minor-related titles are never shown).
const sauce = require('../../lib/sauce');
const log = require('../../lib/log')('sauce');
const { t } = require('../text');
const { adultRefusal } = require('../access');
const { downloadMedia } = require('../media');
const { MessageMedia } = require('../send');
const { findStickerSource } = require('../messages');

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const pct = (similarity, scale = 1) => (similarity * scale).toFixed(1).replace(/\.0$/, '');

function animeBlock(results) {
  const items = results.map((r) => {
    const details = [
      !r.reliable && t('sauce_low_confidence'),
      r.anilistId && t('sauce_link_anilist', { url: `https://anilist.co/anime/${r.anilistId}` }),
      r.malId && t('sauce_link_mal', { url: `https://myanimelist.net/anime/${r.malId}` }),
    ].filter(Boolean).join('\n');
    return t('sauce_anime_item', {
      title: r.title,
      episode: r.episode != null && r.episode !== '' ? t('sauce_episode', { episode: r.episode }) : t('sauce_episode_unknown'),
      at: r.at,
      similarity: pct(r.similarity, 100),
      details,
    });
  });
  return `${t('sauce_anime_head')}\n\n${items.join('\n\n')}`;
}

function mangaBlock(results) {
  const items = results.map((r) =>
    t('sauce_manga_item', {
      title: r.title,
      part: r.part ? ` (${r.part})` : '',
      site: r.site,
      creator: r.creator ? ` | ${r.creator}` : '',
      similarity: pct(r.similarity),
      url: r.url,
    })
  );
  return `${t('sauce_manga_head')}\n\n${items.join('\n\n')}`;
}

// Drops adult results where adult mode is off, and minor-related ones everywhere
function screen(results, adultOk) {
  let hiddenAdult = 0;
  let blocked = 0;
  const shown = results.filter((r) => {
    if (sauce.isBlockedResult(r)) return blocked++, false;
    if (r.adult && !adultOk) return hiddenAdult++, false;
    return true;
  });
  return { shown, hiddenAdult, blocked };
}

module.exports = {
  // /sauce [anime | manga]: send the picture with this as the caption, or reply to one
  async sauce(msg, args) {
    const mode = (args[0] || '').toLowerCase();
    if (mode && mode !== 'anime' && mode !== 'manga') return msg.reply(t('sauce_usage'));
    const source = findStickerSource(msg.raw);
    if (!source) return msg.reply(t('sauce_usage'));
    if (mode === 'manga' && !sauce.hasSauceKey()) return msg.reply(t('sauce_no_key'));
    if (Number(source.node.fileLength || 0) > MAX_MEDIA_BYTES) return msg.reply(t('sticker_too_big'));
    await msg.reply(t('sauce_working'));

    let input;
    try {
      input = await downloadMedia(source);
    } catch (e) {
      log.error('could not download the media:', e.message);
      return msg.reply(t('sticker_download_fail'));
    }

    const adultOk = adultRefusal(msg.from, msg.isOwner) === null;
    const hidden = { hiddenAdult: 0, blocked: 0 };
    let anime = [];
    let manga = [];
    let failure = null;

    try {
      if (mode !== 'manga') {
        try {
          anime = await sauce.traceMoe(await sauce.toJpeg(input, sauce.TRACE_MAX_WIDTH));
        } catch (e) {
          // In auto mode a trace.moe problem is not fatal while SauceNAO can still try
          if (mode === 'anime' || !sauce.hasSauceKey() || e.tooBig) throw e;
          log.error('trace.moe failed, trying SauceNAO:', e.message);
        }
      }
      const animeScreen = screen(anime, adultOk);
      const sure = animeScreen.shown.some((r) => r.reliable);
      if (mode === 'manga' || (mode === '' && sauce.hasSauceKey() && !sure)) {
        manga = await sauce.sauceNao(await sauce.toJpeg(input, sauce.SAUCE_MAX_WIDTH));
      }
    } catch (e) {
      failure = e;
    }

    const a = screen(anime, adultOk);
    const m = screen(manga, adultOk);
    hidden.hiddenAdult = a.hiddenAdult + m.hiddenAdult;
    hidden.blocked = a.blocked + m.blocked;

    if (!a.shown.length && !m.shown.length) {
      if (failure) {
        if (failure.tooBig) return msg.reply(t('sticker_too_big'));
        if (failure.busy) return msg.reply(t('sauce_busy'));
        if (failure.badImage) return msg.reply(t('sauce_bad_image'));
        if (failure.notConfigured) return msg.reply(t('sauce_no_key'));
        if (failure.sourceDown) throw failure;
        log.error('sauce failed:', failure.stack || failure.message);
        return msg.reply(t('sauce_fail'));
      }
      if (hidden.hiddenAdult) return msg.reply(`${t('sauce_adult_hidden')}\n${t(adultRefusal(msg.from, msg.isOwner))}`);
      if (hidden.blocked) return msg.reply(t('sauce_blocked'));
      return msg.reply(t('sauce_none'));
    }

    const parts = [];
    if (a.shown.length) parts.push(animeBlock(a.shown));
    if (m.shown.length) parts.push(mangaBlock(m.shown));
    if (hidden.hiddenAdult) parts.push(t('sauce_adult_hidden_short'));
    if (failure && !failure.tooBig) parts.push(t('sauce_partial'));
    const text = parts.join('\n\n');

    // A short preview clip of the best anime match, never for adult titles
    const best = a.shown[0];
    if (best?.preview && !best.adult) {
      try {
        const clip = await sauce.downloadPreview(`${best.preview}${best.preview.includes('?') ? '&' : '?'}size=m`);
        return await msg.reply(new MessageMedia('video/mp4', clip.toString('base64')), { caption: text });
      } catch (e) {
        log.error('preview clip failed:', e.message);
      }
    }
    await msg.reply(text);
  },
};
