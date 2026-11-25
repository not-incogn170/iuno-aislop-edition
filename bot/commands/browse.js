// Finding manga: /m search, /i details, /r random (MangaDex only), /c chapter list. Ids may belong to any source (see lib/sources).
const { SAFE_RATINGS, ADULT_RATINGS } = require('../../lib/mangadex');
const sources = require('../../lib/sources');
const { t } = require('../text');
const { PREFIX, BATCH_SIZE } = require('../config');
const { adultRefusal, ratingsFor } = require('../access');
const { chapterVars, sendMangaDetails } = require('../format');

module.exports = {
  // /m [source] <title>: source is mangadex (default) or komiku
  async m(msg, args) {
    const { source, query } = sources.parseSearchArgs(args);
    if (!query) return msg.reply(t('usage_manga'));
    const results = await sources.search(source, query, ratingsFor(msg));
    if (!results.length) return msg.reply(t('no_results'));

    const list = results
      .map((m, i) => t('search_item', { n: i + 1, title: m.title, id: m.id, status: m.status || '?', year: m.year ?? '?' }))
      .join('\n\n');
    const buttons = results.map((m) => ({ label: t('btn_copy_title', { title: m.title.slice(0, 18) }), value: m.id }));
    await msg.replyWithButtons(t('search_results', { list, source: source.label }), buttons);
  },

  async i(msg, args) {
    if (!args[0]) return msg.reply(t('usage_info'));
    await sendMangaDetails(msg, await sources.getManga(args[0], ratingsFor(msg)));
  },

  // /r, or /r adult for 18+ titles
  async r(msg, args) {
    const mode = (args[0] || '').toLowerCase();
    if (mode && mode !== 'adult') return msg.reply(t('usage_random'));
    const adult = mode === 'adult';

    if (adult) {
      const refusal = adultRefusal(msg.from, msg.isOwner);
      if (refusal) return msg.reply(t(refusal));
    }
    const manga = await sources.mangadex.getRandom(adult ? ADULT_RATINGS : SAFE_RATINGS);
    if (!manga) return msg.reply(t('random_fail'));
    await sendMangaDetails(msg, manga, t('random_hint', { id: manga.id, another: `${PREFIX}r${adult ? ' adult' : ''}` }));
  },

  // /c <mangaId> [lang] [page]
  async c(msg, args) {
    if (!args[0]) return msg.reply(t('usage_chapters'));
    const lang = args[1] || 'en';
    const page = parseInt(args[2], 10) || 1;
    const { chapters, total, limit } = await sources.getChapters(args[0], lang, page, ratingsFor(msg));
    if (!chapters.length) return msg.reply(t('no_chapters'));

    const list = chapters.map((c) => t('chapter_item', chapterVars(c))).join('\n');
    const copyButton = (c) => ({ label: t('btn_copy_chapter', chapterVars(c)), value: c.id });
    const first = chapters[0];
    const last = chapters[chapters.length - 1];
    const buttons = [copyButton(first)];
    if (last.id !== first.id) buttons.push(copyButton(last));
    buttons.push({ label: t('btn_batch_all', { size: BATCH_SIZE }), value: `${PREFIX}pa ${args[0]} ${lang} 1`, run: true });

    await msg.replyWithButtons(t('chapters_list', { list, page, pages: Math.ceil(total / limit) }), buttons);
  },
};
