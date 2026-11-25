// Reverse image search: "what anime is this?" (trace.moe) and "where is this manga/doujin panel from?" (SauceNAO).
// It knows nothing about WhatsApp or users.
//  - trace.moe works without a key (rate limited). TRACEMOE_API_KEY in .env raises the limits.
//  - SauceNAO needs a free key: SAUCENAO_API_KEY in .env (saucenao.com/user.php > api).
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const axios = require('axios');
const { loadFfmpeg, run } = require('./deps');
const { fail } = require('./errors');
const { isBlockedTag } = require('./rule34');

const TRACE_API = 'https://api.trace.moe/search';
const SAUCENAO_API = 'https://saucenao.com/search.php';
const USER_AGENT = 'WhatsAppMangaBot/1.1';
const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const TRACE_MAX_WIDTH = 640; // trace.moe is tuned for 640x360 frames
const SAUCE_MAX_WIDTH = 1024; // manga pages need more detail
const TRACE_RELIABLE = 0.87; // below this trace.moe itself says a match is probably wrong
const TRACE_MIN = 0.8;
const SAUCENAO_MIN = 70; // percent
const MAX_RESULTS = 3;

// SauceNAO indexes that only hold adult material (FAKKU, nhentai/e-hentai H-Misc, 2D-Market, H-Anime).
// Shown only where adult mode is on. Mixed booru sites are not listed: SauceNAO does not rate their posts.
const ADULT_INDEXES = new Set([16, 18, 19, 22, 38]);

const hasSauceKey = () => !!process.env.SAUCENAO_API_KEY;

// First frame of any picture, sticker, GIF or video, as a JPEG no wider than `maxWidth`.
async function toJpeg(input, maxWidth = TRACE_MAX_WIDTH) {
  if (input.length > MAX_INPUT_BYTES) throw fail('tooBig');
  const ffmpeg = await loadFfmpeg();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'iuno-sauce-'));
  const src = path.join(dir, 'in.bin');
  const dest = path.join(dir, 'out.jpg');
  try {
    await fs.writeFile(src, input);
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, '-frames:v', '1', '-vf', `scale='min(${maxWidth},iw)':-2`, '-q:v', '3', dest]);
    return await fs.readFile(dest);
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const mmss = (s) => {
  const n = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

// Anime frame -> up to MAX_RESULTS likely episodes, best first. Throws .busy (rate limit), .badImage, .sourceDown.
async function traceMoe(jpeg) {
  const headers = { 'Content-Type': 'image/jpeg', 'User-Agent': USER_AGENT };
  if (process.env.TRACEMOE_API_KEY) headers['x-trace-key'] = process.env.TRACEMOE_API_KEY;

  const res = await axios.post(TRACE_API, jpeg, {
    params: { anilistInfo: 1, cutBorders: 1 },
    headers,
    timeout: 45000,
    maxBodyLength: Infinity,
    validateStatus: () => true,
  });
  if (res.status === 429 || res.status === 402) throw fail('busy');
  if (res.status === 400) throw fail('badImage');
  if (res.status >= 400 || !res.data || res.data.error) throw fail('sourceDown', `trace.moe ${res.status}: ${res.data?.error || ''}`);

  return (res.data.result || [])
    .filter((r) => r.similarity >= TRACE_MIN)
    .slice(0, MAX_RESULTS)
    .map((r) => {
      const a = typeof r.anilist === 'object' && r.anilist ? r.anilist : { id: r.anilist };
      return {
        title: a.title?.english || a.title?.romaji || a.title?.native || r.filename || 'Unknown',
        native: a.title?.native || '',
        anilistId: a.id || null,
        malId: a.idMal || null,
        adult: a.isAdult === true,
        episode: r.episode ?? null,
        at: mmss(r.from),
        similarity: r.similarity,
        reliable: r.similarity >= TRACE_RELIABLE,
        preview: r.video || null,
      };
    });
}

// Manga / doujin / illustration -> up to MAX_RESULTS sources. Throws .notConfigured, .busy, .badImage, .sourceDown.
async function sauceNao(jpeg) {
  const key = process.env.SAUCENAO_API_KEY;
  if (!key) throw fail('notConfigured', 'SAUCENAO_API_KEY missing');

  const form = new FormData();
  form.append('file', new Blob([jpeg], { type: 'image/jpeg' }), 'panel.jpg');
  const res = await axios.post(SAUCENAO_API, form, {
    params: { output_type: 2, api_key: key, db: 999, numres: 8, hide: 0 },
    headers: { 'User-Agent': USER_AGENT },
    timeout: 45000,
    maxBodyLength: Infinity,
    validateStatus: () => true,
  });
  if (res.status === 429) throw fail('busy');
  if (res.status === 403) throw fail('notConfigured', 'SauceNAO rejected the API key');
  if (res.status === 400) throw fail('badImage');
  if (res.status >= 400 || !res.data?.header) throw fail('sourceDown', `SauceNAO ${res.status}`);
  if (res.data.header.status > 0) throw fail('sourceDown', 'SauceNAO server error');
  if (res.data.header.status < 0) throw fail('badImage');

  return (res.data.results || [])
    .map((r) => {
      const d = r.data || {};
      const creator = Array.isArray(d.creator) ? d.creator.join(', ') : d.creator || d.member_name || d.author_name || '';
      return {
        site: String(r.header.index_name || '').replace(/^Index #\d+:\s*/, '').replace(/\s*-\s*.*$/, '') || 'Unknown',
        title: d.title || d.eng_name || d.jp_name || d.source || 'Untitled',
        creator,
        part: d.part || '',
        url: (d.ext_urls || [])[0] || '',
        similarity: Number(r.header.similarity) || 0,
        adult: ADULT_INDEXES.has(Number(r.header.index_id)),
      };
    })
    .filter((r) => r.similarity >= SAUCENAO_MIN)
    .slice(0, MAX_RESULTS);
}

// Same hard filter as /r34: a result whose title points at minors is never shown, adult mode or not.
const isBlockedResult = (r) =>
  String(`${r.title} ${r.creator || ''}`)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((w) => w && isBlockedTag(w));

async function downloadPreview(url) {
  const { data } = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000, headers: { 'User-Agent': USER_AGENT }, maxContentLength: 8 * 1024 * 1024 });
  return Buffer.from(data);
}

module.exports = {
  toJpeg, traceMoe, sauceNao, downloadPreview, hasSauceKey, isBlockedResult,
  TRACE_MAX_WIDTH, SAUCE_MAX_WIDTH,
};
