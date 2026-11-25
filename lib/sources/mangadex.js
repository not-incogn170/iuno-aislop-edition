// MangaDex as a source: wraps lib/mangadex.js and returns the same normalized shapes as the other sources.
//   manga:   { id, title, status, year, authors[], tags[], description, cover: { url, headers }, contentRating }
//   chapter: { id, chapter, title }
const md = require('../mangadex');

const manga = (m) => {
  const a = m.attributes;
  const cover = (m.relationships || []).find((r) => r.type === 'cover_art');
  return {
    id: m.id,
    title: md.pickTitle(a),
    status: a.status,
    year: a.year ?? null,
    authors: (m.relationships || []).filter((r) => r.type === 'author').map((r) => r.attributes?.name).filter(Boolean),
    tags: (a.tags || []).map((t) => t.attributes.name.en).filter(Boolean),
    description: a.description?.en || '',
    cover: cover?.attributes?.fileName ? { url: md.coverUrl(m.id, cover.attributes.fileName), headers: {} } : null,
    contentRating: a.contentRating,
  };
};

const chapter = (c) => ({ id: c.id, chapter: c.attributes.chapter ?? null, title: c.attributes.title || '' });

module.exports = {
  key: 'mangadex',
  label: 'MangaDex',
  prefix: '',
  aliases: ['mangadex', 'md', 'dex'],
  checkDelayMs: 500,
  usesLanguage: true,

  async search(query, ratings) {
    return (await md.searchManga(query, ratings)).map(manga);
  },
  async getManga(id, ratings) {
    return manga(await md.getManga(id, ratings));
  },
  async getRandom(ratings) {
    const m = await md.getRandomManga(ratings);
    return m && manga(m);
  },
  async getChapters(id, lang, page, ratings) {
    const r = await md.getChapters(id, lang, page, ratings);
    return { chapters: r.chapters.map(chapter), total: r.total, limit: r.limit };
  },
  async getAllChapters(id, lang, ratings) {
    return (await md.getAllChapters(id, lang, ratings)).map(chapter);
  },
  async getLatestChapter(id, lang, ratings) {
    const c = await md.getLatestChapter(id, lang, ratings);
    return c && chapter(c);
  },
  async getChapterPages(chapterId) {
    return { urls: await md.getChapterPages(chapterId), headers: {} };
  },
  async assertChapterAllowed(chapterId, ratings) {
    await md.assertChapterAllowed(chapterId, ratings);
  },
};
