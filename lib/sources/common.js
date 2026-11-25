// Shared by the scraped sources (komiku): HTTP client with retries, a small cache,
// and genre-based content rating (these sites have no rating field like MangaDex).
const axios = require('axios');
const { fail } = require('../errors');
const { sleep } = require('../util');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// Same list as the MangaDex filter: never shown, whatever the rating settings
const BLOCKED_TAG_NAMES = ['loli', 'lolicon', 'shota', 'shotacon'];
// Genres that make a title adult-only. "Ecchi" is suggestive (allowed), "Mature" alone is not treated as adult.
const ADULT_GENRES = ['hentai', 'adult', 'smut', 'pornographic', 'erotica', 'sexual violence'];
const SUGGESTIVE_GENRES = ['ecchi', 'mature'];

// Returns { contentRating, blocked } for a list of genre names
function classifyGenres(genres) {
  const names = genres.map((g) => String(g).trim().toLowerCase());
  const blocked = names.some((g) => BLOCKED_TAG_NAMES.includes(g));
  let contentRating = 'safe';
  if (names.some((g) => ADULT_GENRES.includes(g))) contentRating = 'pornographic';
  else if (names.some((g) => SUGGESTIVE_GENRES.includes(g))) contentRating = 'suggestive';
  return { contentRating, blocked };
}

// A small expiring cache so one /c or /pa doesn't fetch the same page many times
class TtlCache {
  constructor(ttlMs, max = 200) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.map = new Map();
  }
  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key, value) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
    this.map.set(key, { value, expires: Date.now() + this.ttlMs });
    return value;
  }
  // Cached result of `load()`; failures are not cached
  async wrap(key, load) {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    return this.set(key, await load());
  }
}

// Headers a real Chrome sends. Sites behind Cloudflare reject requests that only carry a User-Agent.
const BROWSER_HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
  'Sec-Ch-Ua-Mobile': '?0',
  'Sec-Ch-Ua-Platform': '"Windows"',
};

// Cookies set by the site are sent back on later requests (Cloudflare and session cookies).
// `extraCookie` is a "name=value; name2=value2" string from .env, e.g. cf_clearance copied from a browser.
class CookieJar {
  constructor(extraCookie = '') {
    this.cookies = new Map();
    for (const part of extraCookie.split(';')) {
      const i = part.indexOf('=');
      if (i > 0) this.cookies.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    }
  }
  store(setCookie) {
    for (const line of [].concat(setCookie || [])) {
      const [pair] = String(line).split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

// What the site actually answered, for the log (Cloudflare's challenge page says "Just a moment")
const describeBlock = (res) => {
  const body = typeof res?.data === 'string' ? res.data : JSON.stringify(res?.data || '');
  const text = body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const cf = /cloudflare|cf-ray|just a moment/i.test(body + JSON.stringify(res?.headers || {})) ? ' [Cloudflare]' : '';
  return `${res?.status}${cf} "${text}"`;
};

// axios instance for one site. GET with up to 2 retries on network errors and 5xx.
// 403/429/503 usually mean the site's bot protection or rate limit: reported as .sourceDown.
// options: baseURL, headers, minGapMs, cookie (initial cookies), userAgent (must match the browser the cookie came from)
function makeClient({ baseURL, headers = {}, minGapMs = 800, cookie = '', userAgent = '' }) {
  const jar = new CookieJar(cookie);
  const ua = userAgent || BROWSER_UA;
  const baseHeaders = { ...BROWSER_HEADERS, 'User-Agent': ua, ...headers };
  const http = axios.create({ baseURL, timeout: 20000, headers: baseHeaders, validateStatus: () => true });
  let last = 0;

  async function get(url, config = {}) {
    for (let attempt = 0; ; attempt++) {
      const wait = last + minGapMs - Date.now();
      if (wait > 0) await sleep(wait); // be gentle with the site
      last = Date.now();
      const cookieHeader = jar.header();
      // AJAX calls (config.headers has X-Requested-With) are not page navigations
      const ajax = config.headers?.['X-Requested-With'];
      let res;
      try {
        res = await http.get(url, {
          ...config,
          headers: {
            ...(ajax ? { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors' } : {}),
            ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            ...config.headers,
          },
        });
      } catch (err) {
        if (attempt >= 2) throw err; // network error
        await sleep(1000 * (attempt + 1));
        continue;
      }
      jar.store(res.headers?.['set-cookie']);
      const status = res.status;
      if (status >= 200 && status < 300) return res.data;
      if (status === 404) throw fail('notFound', `${baseURL}${url} not found`);
      if ([403, 429, 503].includes(status)) {
        const hint = status === 403 && !cookie ? ' (if this is Cloudflare, see "Komiku 403" in the README)' : '';
        throw fail('sourceDown', `${baseURL}${url} blocked: ${describeBlock(res)}${hint}`);
      }
      if (status < 500 || attempt >= 2) throw new Error(`${baseURL}${url} answered ${status}`);
      await sleep(1000 * (attempt + 1));
    }
  }
  return { http, get, userAgent: ua };
}

// "Chapter 12.5" -> "12.5", "Ch.7 - Title" -> "7"; null when there is no number
const chapterNumber = (text) => (String(text || '').match(/(\d+(?:\.\d+)?)/) || [])[1] ?? null;

// Chapter ids carry their manga: "<chapter>+<manga>", so a chapter can be checked against the content rules
const joinChapterId = (chapterId, mangaId) => `${chapterId}+${mangaId}`;
function splitChapterId(id) {
  const i = String(id).lastIndexOf('+');
  if (i < 1 || i === id.length - 1) throw fail('notFound', 'bad chapter id');
  return { chapterId: id.slice(0, i), mangaId: id.slice(i + 1) };
}

const absolute = (base, url) => {
  try {
    return url ? new URL(url, base).href : '';
  } catch {
    return '';
  }
};

module.exports = {
  classifyGenres,
  TtlCache,
  makeClient,
  chapterNumber,
  joinChapterId,
  splitChapterId,
  absolute,
};
