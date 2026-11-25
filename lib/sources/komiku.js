// Komiku (komiku.org, Indonesian). Komiku has no public JSON API: search goes through its own
// listing host api.komiku.org (which answers with HTML fragments) and everything else is read from the pages.
// All selectors are in the parse* functions at the top, so a site redesign only touches those.
const cheerio = require('cheerio');
const { fail } = require('../errors');
const { classifyGenres, TtlCache, makeClient, chapterNumber, joinChapterId, splitChapterId, absolute } = require('./common');

const BASE = 'https://komiku.org';
const API = 'https://api.komiku.org';
const client = makeClient({
  baseURL: BASE,
  headers: { Referer: `${BASE}/` },
  cookie: process.env.KOMIKU_COOKIE || '',
  userAgent: process.env.KOMIKU_USER_AGENT || '',
});
const IMAGE_HEADERS = { Referer: `${BASE}/`, 'User-Agent': client.userAgent, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' };
const detailCache = new TtlCache(10 * 60 * 1000);

// "https://komiku.org/manga/one-piece/" -> "one-piece"
const slugOf = (href) => (String(href || '').match(/\/manga\/([^/?#]+)/) || [])[1] || null;

// ---------- parsing ----------
function parseSearch(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('.bge').each((_, el) => {
    const row = $(el);
    const link = row.find('a[href*="/manga/"]').first();
    const id = slugOf(link.attr('href'));
    const title = row.find('h3').first().text().trim();
    if (!id || !title) return;
    out.push({ id, title });
  });
  return out;
}

const STATUS = { berjalan: 'ongoing', tamat: 'completed', hiatus: 'hiatus' };

function parseDetail(html, id) {
  const $ = cheerio.load(html);
  const title = ($('h1 span[itemprop="name"]').first().text() || $('h1').first().text()).replace(/^\s*Komik\s+/i, '').trim();
  if (!title) throw fail('notFound', `komiku: no title on page for ${id}`);

  const info = {};
  $('table.inftable tr').each((_, tr) => {
    const cells = $(tr).find('td');
    if (cells.length >= 2) info[$(cells[0]).text().trim().toLowerCase()] = $(cells[1]).text().trim();
  });

  const genres = $('ul.genre li.genre a, ul.genre a').map((_, a) => $(a).text().trim()).get().filter(Boolean);
  const { contentRating, blocked } = classifyGenres(genres);

  const description = ($('p.desc').first().text() || $('.desc').first().text()).replace(/\s+/g, ' ').trim();
  const coverSrc = $('.ims img').first().attr('src') || $('img[itemprop="image"]').first().attr('src') || '';
  const status = (info.status || '').toLowerCase();

  // Chapter rows are newest first
  const chapters = [];
  $('#daftarChapter tr, #Daftar_Chapter tr').each((_, tr) => {
    const a = $(tr).find('td.judulseries a, a').first();
    const href = a.attr('href') || '';
    const slug = href.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, '');
    if (!slug || slug.includes('/')) return;
    const text = a.text().replace(/\s+/g, ' ').trim();
    chapters.push({ id: joinChapterId(slug, id), chapter: chapterNumber(text), title: '' });
  });
  chapters.reverse();

  return {
    manga: {
      id,
      title,
      status: STATUS[status] || status || '?',
      year: null,
      authors: [info.pengarang, info.ilustrator].filter(Boolean),
      tags: genres,
      description,
      cover: coverSrc ? { url: absolute(BASE, coverSrc), headers: IMAGE_HEADERS } : null,
      contentRating,
      blocked,
    },
    chapters,
  };
}

function parseReader(html) {
  const $ = cheerio.load(html);
  return $('#Baca_Komik img')
    .map((_, img) => $(img).attr('src') || $(img).attr('data-src') || '')
    .get()
    .map((u) => absolute(BASE, u.trim()))
    .filter(Boolean);
}

// ---------- source ----------
const load = (id) =>
  detailCache.wrap(id, async () => parseDetail(await client.get(`/manga/${encodeURIComponent(id)}/`), id));

async function getManga(id, ratings) {
  const { manga } = await load(id);
  if (manga.blocked || !ratings.includes(manga.contentRating)) throw fail('blocked');
  return manga;
}

async function getAllChapters(id, _lang, ratings) {
  await getManga(id, ratings);
  return (await load(id)).chapters;
}

module.exports = {
  key: 'komiku',
  label: 'Komiku',
  prefix: 'kk:',
  aliases: ['komiku', 'kk', 'ki'],
  checkDelayMs: 2000,
  usesLanguage: false, // Indonesian only
  parseSearch,
  parseDetail,
  parseReader,

  async search(query) {
    const html = await client.get(`${API}/`, { params: { post_type: 'manga', s: query } });
    return parseSearch(html).slice(0, 5);
  },
  getManga,
  getAllChapters,
  async getChapters(id, lang, page, ratings) {
    const all = await getAllChapters(id, lang, ratings);
    const limit = 15;
    return { chapters: all.slice((page - 1) * limit, page * limit), total: all.length, limit };
  },
  async getLatestChapter(id, lang, ratings) {
    const all = await getAllChapters(id, lang, ratings);
    return all[all.length - 1] || null;
  },
  async getChapterPages(composite) {
    const { chapterId } = splitChapterId(composite);
    const urls = parseReader(await client.get(`/${encodeURIComponent(chapterId)}/`));
    if (!urls.length) throw fail('sourceDown', `komiku: no images found for ${chapterId}`);
    return { urls, headers: IMAGE_HEADERS };
  },
  async assertChapterAllowed(composite, ratings) {
    await getManga(splitChapterId(composite).mangaId, ratings);
  },
};
