const axios = require('axios');
const { loadPackage, installPackage, notReady } = require('./deps');
const { fail } = require('./errors');
const log = require('./log')('youtube');
const { sleep } = require('./util');

const PACKAGE = 'btch-downloader';
const HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];
const VIDEO_ID_RE = /^[\w-]{11}$/;
const INFO_TRIES = 3;
const FILE_TRIES = 3;
const FILE_TIMEOUT_MS = 3 * 60 * 1000;
const MIN_FILE_BYTES = 10 * 1024;
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;

function isYoutube(url) {
  try {
    const { hostname } = new URL(url);
    return HOSTS.some((d) => hostname === d || hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    let id;
    if (u.hostname === 'youtu.be' || u.hostname.endsWith('.youtu.be')) id = parts[0];
    else if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) id = parts[1];
    else id = u.searchParams.get('v');
    return VIDEO_ID_RE.test(id || '') ? `https://www.youtube.com/watch?v=${id}` : url;
  } catch {
    return url;
  }
}

let youtubeFn;
let loading;
let updateTimer;

function pickFn(mod) {
  const fn = mod?.youtube || mod?.default?.youtube;
  if (typeof fn !== 'function') throw notReady(`${PACKAGE} has no youtube() function`);
  return fn;
}

async function loadBtch() {
  if (youtubeFn) return youtubeFn;
  loading ??= loadPackage(PACKAGE)
    .then((mod) => (youtubeFn = pickFn(mod)))
    .finally(() => (loading = undefined));
  return loading;
}

async function updatePackage() {
  try {
    await installPackage(`${PACKAGE}@latest`);
    for (const key of Object.keys(require.cache)) {
      if (/node_modules[\\/](btch-downloader|btch-http)[\\/]/.test(key)) delete require.cache[key];
    }
    youtubeFn = pickFn(require(PACKAGE));
    log.info(`${PACKAGE} is up to date`);
  } catch (e) {
    log.error(`${PACKAGE} update failed, keeping the current version:`, e.message);
  }
}

async function prepare() {
  await loadBtch();
  if (updateTimer) return;
  updatePackage();
  updateTimer = setInterval(updatePackage, UPDATE_INTERVAL_MS);
  updateTimer.unref();
}

const isHttp = (v) => typeof v === 'string' && /^https?:\/\//i.test(v);

function findLink(data, kind) {
  const keys = kind === 'audio' ? ['mp3', 'audio', 'audioUrl'] : ['mp4', 'video', 'videoUrl'];
  const roots = [data, data?.result, data?.data].filter((o) => o && typeof o === 'object');
  for (const root of roots) {
    for (const key of keys) {
      const v = root[key];
      if (isHttp(v)) return v;
      const nested = v && typeof v === 'object' && [v.url, v.link, v.download].find(isHttp);
      if (nested) return nested;
    }
  }
  return null;
}

const titleOf = (data) => String(data?.title || data?.result?.title || data?.data?.title || '');

async function fetchInfo(url) {
  const youtube = await loadBtch();
  const link = normalizeUrl(url);
  let lastError;
  for (let i = 0; i < INFO_TRIES; i++) {
    try {
      const data = await youtube(link);
      if (data && data.status !== false && (findLink(data, 'video') || findLink(data, 'audio'))) return data;
      lastError = new Error(data?.message || data?.note || 'no download links in the response');
    } catch (e) {
      lastError = e;
    }
    log.debug(`attempt ${i + 1}/${INFO_TRIES} failed:`, lastError.message);
    if (i < INFO_TRIES - 1) await sleep(1500 * (i + 1));
  }
  log.error(`could not get links for ${link}:`, lastError.message);
  throw fail('unavailable');
}

async function fetchFile(link, maxBytes) {
  let lastError;
  for (let i = 0; i < FILE_TRIES; i++) {
    try {
      const res = await axios.get(link, {
        responseType: 'arraybuffer',
        timeout: FILE_TIMEOUT_MS,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        maxRedirects: 5,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', Accept: '*/*' },
      });
      const type = String(res.headers['content-type'] || '');
      const buf = Buffer.from(res.data);
      if (/text\/html|application\/json/i.test(type) || buf.length < MIN_FILE_BYTES) {
        throw new Error(`not media (${type || 'no content type'}, ${buf.length} bytes)`);
      }
      return buf;
    } catch (e) {
      if (/maxContentLength|maxBodyLength|exceeded/i.test(e.message)) throw fail('tooBig');
      lastError = e;
      log.debug(`file attempt ${i + 1}/${FILE_TRIES} failed:`, e.message);
      if (i < FILE_TRIES - 1) await sleep(2000 * (i + 1));
    }
  }
  log.error('file download failed:', lastError.message);
  throw fail('unavailable');
}

async function download(url, kind, { maxBytes, finish }) {
  const data = await fetchInfo(url);
  const link = findLink(data, kind);
  if (!link) throw fail('unavailable');

  const attempt = async (from) => finish(await fetchFile(from, maxBytes));
  let media;
  try {
    media = await attempt(link);
  } catch (e) {
    if (e.tooBig || e.timeout || e.notReady) throw e;
    const fresh = findLink(await fetchInfo(url), kind);
    if (!fresh || fresh === link) throw e;
    media = await attempt(fresh);
  }

  const name = titleOf(data).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'youtube';
  return { ...media, filename: `${name}${media.ext}` };
}

async function links(url) {
  const data = await fetchInfo(url);
  const items = [];
  const video = findLink(data, 'video');
  const audio = findLink(data, 'audio');
  if (video) items.push({ label: 'Video (MP4)', url: video });
  if (audio) items.push({ label: 'Audio (MP3)', url: audio });
  return { title: titleOf(data), items };
}

module.exports = { isYoutube, download, links, prepare };
