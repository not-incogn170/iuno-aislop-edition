const axios = require('axios');
const { fail } = require('./errors');
const log = require('./log')('mangadex');

const API = 'https://api.mangadex.org';
const USER_AGENT = 'WhatsAppMangaBot/1.1';

const SAFE_RATINGS = ['safe', 'suggestive'];
const ADULT_RATINGS = ['erotica', 'pornographic'];

const BLOCKED_TAG_NAMES = ['loli', 'lolicon', 'shota', 'shotacon'];
let blockedTagIds = [];
let tagsLoaded = false;

const http = axios.create({
  baseURL: API,
  timeout: 20000,
  headers: { 'User-Agent': USER_AGENT },
});

async function loadBlockedTags() {
  try {
    const { data } = await http.get('/manga/tag');
    blockedTagIds = data.data
      .filter((t) => BLOCKED_TAG_NAMES.includes((t.attributes.name.en || '').toLowerCase()))
      .map((t) => t.id);
    tagsLoaded = true;
  } catch (err) {
    log.error('Could not load the tag list, adult mode is disabled:', err.message);
  }
}

const isTagsLoaded = () => tagsLoaded;

const hasBlockedTag = (manga) =>
  (manga.attributes.tags || []).some((t) => blockedTagIds.includes(t.id));

function assertAllowed(manga, ratings) {
  if (!ratings.includes(manga.attributes.contentRating) || hasBlockedTag(manga)) throw fail('blocked');
}

async function assertChapterAllowed(chapterId, ratings = SAFE_RATINGS) {
  const { data } = await http.get(`/chapter/${chapterId}`, { params: { includes: ['manga'] } });
  const manga = data.data.relationships.find((r) => r.type === 'manga');
  if (manga?.attributes) assertAllowed(manga, ratings);
}

const pickTitle = (attrs) => attrs.title.en || Object.values(attrs.title)[0] || 'Untitled';

const coverUrl = (mangaId, fileName, size = 256) =>
  `https://uploads.mangadex.org/covers/${mangaId}/${fileName}.${size}.jpg`;

async function searchManga(query, ratings = SAFE_RATINGS) {
  const { data } = await http.get('/manga', {
    params: {
      title: query,
      limit: 5,
      contentRating: ratings,
      excludedTags: blockedTagIds,
      'order[relevance]': 'desc',
    },
  });
  return data.data;
}

async function getManga(id, ratings = SAFE_RATINGS) {
  const { data } = await http.get(`/manga/${id}`, {
    params: { includes: ['author', 'cover_art'] },
  });
  assertAllowed(data.data, ratings);
  return data.data;
}

async function getRandomManga(ratings = SAFE_RATINGS) {
  for (let i = 0; i < 3; i++) {
    const { data } = await http.get('/manga/random', {
      params: { contentRating: ratings, excludedTags: blockedTagIds, includes: ['author', 'cover_art'] },
    });
    try {
      assertAllowed(data.data, ratings);
      return data.data;
    } catch (e) {
      if (!e.blocked) throw e;
    }
  }
  return null;
}

async function getChapters(mangaId, lang = 'en', page = 1, ratings = SAFE_RATINGS) {
  const limit = 15;
  const { data } = await http.get(`/manga/${mangaId}/feed`, {
    params: {
      translatedLanguage: [lang],
      contentRating: ratings,
      limit,
      offset: (page - 1) * limit,
      'order[chapter]': 'asc',
    },
  });
  return { chapters: data.data, total: data.total, limit };
}

async function getAllChapters(mangaId, lang = 'en', ratings = SAFE_RATINGS) {
  const limit = 100;
  const all = [];
  for (let offset = 0; ; offset += limit) {
    const { data } = await http.get(`/manga/${mangaId}/feed`, {
      params: {
        translatedLanguage: [lang],
        contentRating: ratings,
        limit,
        offset,
        'order[chapter]': 'asc',
        'order[volume]': 'asc',
      },
    });
    all.push(...data.data);
    if (offset + limit >= data.total || !data.data.length) break;
  }
  const seen = new Set();
  return all.filter((c) => {
    if (c.attributes.externalUrl || !c.attributes.pages) return false;
    const key = c.attributes.chapter ?? c.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function getLatestChapter(mangaId, lang = 'en', ratings = SAFE_RATINGS) {
  const { data } = await http.get(`/manga/${mangaId}/feed`, {
    params: {
      translatedLanguage: [lang],
      contentRating: ratings,
      limit: 1,
      'order[publishAt]': 'desc',
    },
  });
  return data.data[0] || null;
}

async function getChapterPages(chapterId) {
  const { data } = await http.get(`/at-home/server/${chapterId}`);
  const { baseUrl, chapter } = data;
  return chapter.dataSaver.map((f) => `${baseUrl}/data-saver/${chapter.hash}/${f}`);
}

module.exports = {
  SAFE_RATINGS,
  ADULT_RATINGS,
  loadBlockedTags,
  isTagsLoaded,
  pickTitle,
  coverUrl,
  searchManga,
  getManga,
  getRandomManga,
  getChapters,
  getAllChapters,
  getLatestChapter,
  getChapterPages,
  assertChapterAllowed,
};
