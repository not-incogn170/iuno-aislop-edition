// MyAnimeList official API v2 (https://myanimelist.net/apiconfig/references/api/v2).
// Needs a free Client ID in MAL_CLIENT_ID (create one at https://myanimelist.net/apiconfig).
// v2 has no news, schedule or episode endpoints, so:
//   - the schedule is built from the broadcast day/time of the current season's anime
//   - news comes from MAL's public news RSS feed (site-wide, not per title)
// It knows nothing about WhatsApp, users or the database.
const axios = require('axios');
const { fail } = require('./errors');
const { sleep } = require('./util');
const log = require('./log')('mal');

const USER_AGENT = 'WhatsAppMangaBot/1.1';
const NEWS_FEED = process.env.MAL_NEWS_FEED || 'https://myanimelist.net/rss/news.xml';

const http = axios.create({
  baseURL: 'https://api.myanimelist.net/v2',
  timeout: 20000,
  headers: { 'User-Agent': USER_AGENT },
});

const isConfigured = () => !!process.env.MAL_CLIENT_ID;

const MIN_GAP_MS = 350;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map(); // url+params -> { at, data }
let chain = Promise.resolve();
let lastCall = 0;

// One request at a time, spaced out. `fresh` skips the cache. A 429 is retried once after a pause.
function get(url, params = {}, fresh = false) {
  const key = url + JSON.stringify(params);
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.data);

  const run = async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    for (let attempt = 0; ; attempt++) {
      lastCall = Date.now();
      try {
        const { data } = await http.get(url, { params, headers: { 'X-MAL-CLIENT-ID': process.env.MAL_CLIENT_ID } });
        if (cache.size > 200) cache.clear();
        cache.set(key, { at: Date.now(), data });
        return data;
      } catch (err) {
        const status = err.response?.status;
        if (status === 404) throw fail('notFound');
        if (status === 401 || status === 403) throw fail('badClientId');
        if (status === 429 && attempt === 0) {
          log.warn('rate limited by MAL, retrying');
          await sleep(2000);
          continue;
        }
        throw err;
      }
    }
  };
  const result = chain.then(run, run);
  chain = result.catch(() => {}); // a failed call must not break the queue
  return result;
}

// ---------- shaping ----------
const pretty = (s) => (s ? String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '?');
const MEDIA = { tv: 'TV', ova: 'OVA', ona: 'ONA', tv_special: 'TV Special', cm: 'CM', pv: 'PV', oel: 'OEL' };
const media = (s) => MEDIA[s] || pretty(s);
const num = (v) => (v == null ? 'n/a' : Number(v).toFixed(2).replace(/\.?0+$/, ''));
const names = (list, max = 5) => (list || []).slice(0, max).map((x) => x.name).join(', ') || '?';
const dates = (n) => `${n.start_date || '?'} to ${n.end_date || '?'}`;
const person = (a) => [a.node?.first_name, a.node?.last_name].filter(Boolean).join(' ');

// MAL marks hentai as nsfw "black". Those titles are never shown, same as the bot's 18+ blocking elsewhere.
const isExplicit = (n) => n.nsfw === 'black';

const common = (n, kind) => ({
  kind,
  id: n.id,
  title: n.alternative_titles?.en || n.title,
  original: n.title,
  titles: [...new Set([n.alternative_titles?.en, n.title].filter(Boolean))],
  type: media(n.media_type),
  rawStatus: n.status || null,
  status: pretty(n.status),
  score: num(n.mean),
  rank: n.rank ? `#${n.rank}` : 'n/a',
  popularity: n.popularity ? `#${n.popularity}` : 'n/a',
  genres: names(n.genres, 6),
  synopsis: (n.synopsis || '').replace(/\s*\[Written by MAL Rewrite\]\s*/g, '').trim(),
  image: n.main_picture?.large || n.main_picture?.medium || null,
  url: `https://myanimelist.net/${kind}/${n.id}`,
  members: n.num_list_users || 0,
});

function shapeAnime(n) {
  const b = n.broadcast;
  return {
    ...common(n, 'anime'),
    episodes: n.num_episodes || '?',
    aired: dates(n),
    season: n.start_season ? `${pretty(n.start_season.season)} ${n.start_season.year}` : '?',
    studios: names(n.studios, 3),
    broadcastDay: b?.day_of_the_week || null, // 'monday'..'sunday', Japan time
    broadcastTime: b?.start_time || null, // 'HH:MM', Japan time
    broadcast: b?.day_of_the_week ? `${pretty(b.day_of_the_week)}s${b.start_time ? ` at ${b.start_time}` : ''} (JST)` : '?',
  };
}

function shapeManga(n) {
  return {
    ...common(n, 'manga'),
    chapters: n.num_chapters || '?',
    volumes: n.num_volumes || '?',
    published: dates(n),
    authors: (n.authors || []).slice(0, 3).map(person).filter(Boolean).join(', ') || '?',
    magazine: names((n.serialization || []).map((s) => s.node), 2),
  };
}

const SHAPERS = { anime: shapeAnime, manga: shapeManga };

const DETAIL_FIELDS = {
  anime: 'id,title,main_picture,alternative_titles,start_date,end_date,synopsis,mean,rank,popularity,num_list_users,nsfw,genres,media_type,status,num_episodes,start_season,broadcast,studios',
  manga: 'id,title,main_picture,alternative_titles,start_date,end_date,synopsis,mean,rank,popularity,num_list_users,nsfw,genres,media_type,status,num_volumes,num_chapters,authors{first_name,last_name},serialization{name}',
};
const LIST_FIELDS = {
  anime: 'mean,media_type,num_episodes,status,nsfw,num_list_users,broadcast,alternative_titles',
  manga: 'mean,media_type,num_chapters,status,nsfw,num_list_users,alternative_titles',
};

// ---------- lookups ----------
// Full details for one id, or null if MAL has no such title. `fresh` skips the cache.
async function getDetails(kind, id, fresh = false) {
  try {
    const n = await get(`/${kind}/${id}`, { fields: DETAIL_FIELDS[kind] }, fresh);
    if (isExplicit(n)) throw fail('blocked');
    return SHAPERS[kind](n);
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// Top matches for a title (MAL needs at least 3 characters): shaped list entries
async function search(kind, query, limit = 5) {
  const data = await get(`/${kind}`, { q: query, limit: limit + 2, nsfw: 0, fields: LIST_FIELDS[kind] });
  return (data.data || []).map((x) => x.node).filter((n) => !isExplicit(n)).slice(0, limit).map(SHAPERS[kind]);
}

// Best match for a title, or the title with that MAL id when given digits. Full details, or null.
async function find(kind, query) {
  if (/^\d{1,7}$/.test(query)) return getDetails(kind, query);
  const [first] = await search(kind, query, 1);
  return first ? getDetails(kind, first.id) : null;
}

// anime filters -> ranking_type; manga filters -> ranking_type. No filter = highest rated ('all')
const FILTERS = {
  anime: { airing: 'airing', upcoming: 'upcoming', popular: 'bypopularity', favorite: 'favorite', movie: 'movie' },
  manga: { manga: 'manga', novels: 'novels', oneshots: 'oneshots', manhwa: 'manhwa', manhua: 'manhua', popular: 'bypopularity', favorite: 'favorite' },
};

async function getTop(kind, filter, limit = 10) {
  const data = await get(`/${kind}/ranking`, { ranking_type: filter ? FILTERS[kind][filter] : 'all', limit: limit + 3, nsfw: 0, fields: `${LIST_FIELDS[kind]},rank` });
  return (data.data || [])
    .map((x) => ({ ...x.node, rank: x.ranking?.rank }))
    .filter((n) => !isExplicit(n))
    .slice(0, limit)
    .map(SHAPERS[kind]);
}

const SEASONS = ['winter', 'spring', 'summer', 'fall'];

// Japan time, the clock MAL's broadcast data uses: { day: 'monday', date: 'YYYY-MM-DD', minutes }
function jstNow(now = Date.now()) {
  const d = new Date(now + 9 * 3600 * 1000);
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  return { day: days[d.getUTCDay()], date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

function seasonOf(offset = 0, now = Date.now()) {
  const d = new Date(now + 9 * 3600 * 1000);
  let index = Math.floor(d.getUTCMonth() / 3) + offset;
  let year = d.getUTCFullYear();
  if (index > 3) {
    index -= 4;
    year += 1;
  }
  return { year, season: SEASONS[index] };
}

// 'now' = this season, 'upcoming' = next season, most popular first (the 100 most popular are fetched)
async function getSeason(which = 'now', limit = 10) {
  const { year, season } = seasonOf(which === 'upcoming' ? 1 : 0);
  const data = await get(`/anime/season/${year}/${season}`, { sort: 'anime_num_list_users', limit: 100, nsfw: 0, fields: LIST_FIELDS.anime });
  return (data.data || []).map((x) => x.node).filter((n) => !isExplicit(n)).slice(0, limit).map(shapeAnime);
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// Anime of the current season that broadcast on a weekday (Japan time), most popular first
async function getSchedule(day, limit = 12) {
  const all = await getSeason('now', 100);
  return all.filter((e) => e.broadcastDay === day && e.rawStatus === 'currently_airing').slice(0, limit);
}

// ---------- news (MAL's public RSS feed) ----------
const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]).trim() : '';
};

let feedCache = null;

// All items of the feed: [{ title, url, date, excerpt }]. Throws if the feed can't be read.
async function getFeed(fresh = false) {
  if (!fresh && feedCache && Date.now() - feedCache.at < CACHE_MS) return feedCache.items;
  const { data } = await axios.get(NEWS_FEED, { timeout: 15000, responseType: 'text', transformResponse: [(d) => d], headers: { 'User-Agent': USER_AGENT } });
  const items = [...String(data).matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const x = m[1];
    const time = Date.parse(tag(x, 'pubDate'));
    return {
      title: tag(x, 'title'),
      url: tag(x, 'link'),
      date: Number.isNaN(time) ? '' : new Date(time).toISOString().slice(0, 10),
      excerpt: tag(x, 'description').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    };
  }).filter((i) => i.title && i.url);
  if (!items.length) throw new Error('news feed has no items');
  feedCache = { at: Date.now(), items };
  return items;
}

// Latest news, optionally only items whose title or text contains every word of `keyword`
async function getNews(keyword = '', limit = 5) {
  const words = keyword.toLowerCase().split(/\s+/).filter(Boolean);
  const items = await getFeed();
  return items.filter((i) => words.every((w) => `${i.title} ${i.excerpt}`.toLowerCase().includes(w))).slice(0, limit);
}

// Names a headline might use for a title: the full name and the short name before a subtitle
// ("Frieren: Beyond Journey's End" -> "Frieren"). Short names need 5+ characters to avoid false matches.
function nameVariants(titles) {
  const out = new Set();
  for (const raw of titles) {
    const full = raw.trim();
    if (full.length >= 3) out.add(full);
    const head = full.split(/\s*:\s+|\s+[-\u2013]\s+/)[0].trim();
    if (head.length >= 5) out.add(head);
  }
  return [...out];
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// News items whose headline mentions one of a title's names as a whole word or phrase
function newsAbout(items, titles) {
  const patterns = nameVariants(titles).map((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}($|[^\\p{L}\\p{N}])`, 'iu'));
  return items.filter((i) => patterns.some((re) => re.test(i.title)));
}

async function downloadImage(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000, maxContentLength: 5 * 1024 * 1024 });
  return { buf: Buffer.from(res.data), mime: res.headers['content-type'] || 'image/jpeg' };
}

module.exports = {
  isConfigured, find, search, getDetails, getTop, getSeason, getSchedule, getNews, getFeed, newsAbout, downloadImage,
  jstNow, pretty, FILTERS, DAYS,
};
