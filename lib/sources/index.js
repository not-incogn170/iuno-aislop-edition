// Manga sources behind one interface. An id says which source it belongs to:
//   no prefix  -> MangaDex (UUID, as before)     kk:<slug>            -> Komiku
//   (Komiku chapter ids: kk:<chapter>+<manga>, so a chapter can be checked against the content rules)
// Everything returned has full (prefixed) ids, so callers pass ids around without knowing the source.
// Sources return { id, title, status, year, authors, tags, description, cover, contentRating } for manga
// and { id, chapter, title } for chapters.
const { fail } = require('../errors');
const log = require('../log')('sources');

const all = [require('./mangadex'), require('./komiku')];
const byKey = Object.fromEntries(all.map((s) => [s.key, s]));
const DEFAULT = byKey.mangadex;

// Which source an id belongs to, and the id without its prefix
function resolve(id) {
  const s = all.find((x) => x.prefix && String(id).startsWith(x.prefix));
  if (!s) return { source: DEFAULT, raw: String(id) };
  const raw = String(id).slice(s.prefix.length);
  if (!raw) throw fail('notFound', 'empty id');
  return { source: s, raw };
}

// "komiku", "kk", "mangadex"... -> source, or null
const sourceByName = (name) => {
  const n = String(name || '').toLowerCase();
  return all.find((s) => s.aliases.includes(n)) || null;
};

// ["komiku", "one", "piece"] -> { source: komiku, query: "one piece" }; without a source name it is MangaDex
function parseSearchArgs(args) {
  const source = sourceByName(args[0]);
  return source && args.length > 1 ? { source, query: args.slice(1).join(' ') } : { source: DEFAULT, query: args.join(' ') };
}

const withPrefix = (s, m) => ({ ...m, id: s.prefix + m.id, source: s.key });
const chapterWithPrefix = (s, c) => c && { ...c, id: s.prefix + c.id };

async function search(source, query, ratings) {
  const results = await source.search(query, ratings);
  if (source === DEFAULT) return results.map((m) => withPrefix(source, m));

  // Scraped sources can't filter by rating in the search itself, so every hit is checked against
  // its own page (cached for the later /i or /c). Disallowed or blocked titles are dropped.
  const checked = await Promise.allSettled(results.map((r) => source.getManga(r.id, ratings)));
  const out = [];
  checked.forEach((c, i) => {
    if (c.status === 'fulfilled') out.push(withPrefix(source, c.value));
    else if (!c.reason?.blocked) log.warn(`${source.key}: could not read ${results[i].id}:`, c.reason?.message);
  });
  // everything failed for a reason other than filtering: show the real error instead of "no results"
  if (!out.length && checked.length && checked.every((c) => c.status === 'rejected' && !c.reason?.blocked)) throw checked[0].reason;
  return out;
}

async function getManga(id, ratings) {
  const { source, raw } = resolve(id);
  return withPrefix(source, await source.getManga(raw, ratings));
}

async function getChapters(id, lang, page, ratings) {
  const { source, raw } = resolve(id);
  const r = await source.getChapters(raw, lang, page, ratings);
  return { ...r, chapters: r.chapters.map((c) => chapterWithPrefix(source, c)) };
}

async function getAllChapters(id, lang, ratings) {
  const { source, raw } = resolve(id);
  return (await source.getAllChapters(raw, lang, ratings)).map((c) => chapterWithPrefix(source, c));
}

async function getLatestChapter(id, lang, ratings) {
  const { source, raw } = resolve(id);
  return chapterWithPrefix(source, await source.getLatestChapter(raw, lang, ratings));
}

const getChapterPages = (chapterId) => {
  const { source, raw } = resolve(chapterId);
  return source.getChapterPages(raw);
};

const assertChapterAllowed = (chapterId, ratings) => {
  const { source, raw } = resolve(chapterId);
  return source.assertChapterAllowed(raw, ratings);
};

// Pause between two checks of the same source (updates.js)
const checkDelayMs = (id) => resolve(id).source.checkDelayMs;

// Safe text for a file name made from an id
const fileTag = (id) => String(id).replace(/[^\w.-]+/g, '_').slice(0, 40);

module.exports = {
  sources: all,
  mangadex: DEFAULT,
  resolve,
  sourceByName,
  parseSearchArgs,
  search,
  getManga,
  getChapters,
  getAllChapters,
  getLatestChapter,
  getChapterPages,
  assertChapterAllowed,
  checkDelayMs,
  fileTag,
};
