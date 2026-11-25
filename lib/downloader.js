// Downloader API: download(url, kind) returns a WhatsApp-ready file, getLinks(url) returns direct links to the original media.
// YouTube goes through btch-downloader (youtube.js), every other site through yt-dlp (ytdlp.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const ytdlp = require('./ytdlp');
const youtube = require('./youtube');
const { prepareMedia } = require('./media');
const { linksFromInfo, verifyLinks } = require('./links');
const { fail } = require('./errors');
const log = require('./log')('downloader');

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_MINUTES = 15;
const MAX_PARALLEL = 2;
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const LINKS_TIMEOUT_MS = 60 * 1000;

// Only these sites (and their subdomains) are accepted, so the bot can't be pointed at other servers
const SITES = [
  'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch',
  'twitter.com', 'x.com', 'reddit.com', 'redd.it', 'pinterest.com', 'pin.it', 'soundcloud.com',
  'vimeo.com', 'threads.net', 'threads.com', 'twitch.tv', 'dailymotion.com', 'snapchat.com', 'bilibili.com',
];

// Prefers H.264/AAC MP4 up to 720p, which WhatsApp plays inline. Anything else is converted by lib/media.js.
const VIDEO_FORMAT =
  'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b';

// What yt-dlp may leave in the folder, best choice first
const EXTENSIONS = {
  video: ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.avi', '.flv', '.ts'],
  audio: ['.mp3', '.m4a', '.aac', '.opus', '.ogg', '.wav', '.flac'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'],
};
const PICK_ORDER = { video: ['video', 'image'], audio: ['audio'] }; // photo posts count as a "video" download

function isSupported(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) && SITES.some((d) => hostname === d || hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

// Call once at startup. Each backend is prepared on its own, so one failing doesn't block the other.
async function prepare() {
  const backends = { 'yt-dlp': ytdlp.prepare, 'btch-downloader': youtube.prepare };
  await Promise.all(
    Object.entries(backends).map(([name, start]) => start().catch((e) => log.error(`${name} not ready:`, e.message)))
  );
}

// Only MAX_PARALLEL jobs run at once; the rest are refused with .busy
let active = 0;
async function withSlot(task) {
  if (active >= MAX_PARALLEL) throw fail('busy');
  active++;
  try {
    return await task();
  } finally {
    active--;
  }
}

// ---------- download a file ----------
const finishMedia = (kind) => (buf) => prepareMedia(buf, kind, { maxBytes: MAX_BYTES });

function listDownloads(dir, kind) {
  const files = fs.readdirSync(dir).map((name) => ({ name, ext: path.extname(name).toLowerCase(), size: fs.statSync(path.join(dir, name)).size }));
  for (const group of PICK_ORDER[kind]) {
    const match = files.filter((f) => EXTENSIONS[group].includes(f.ext)).sort((a, b) => b.size - a.size);
    if (match.length) return match;
  }
  return [];
}

async function downloadWithYtdlp(url, kind) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
  try {
    const flags = {
      restrictFilenames: true,
      output: path.join(dir, '%(id).60s.%(ext)s'),
      maxFilesize: `${MAX_BYTES / 1024 / 1024}M`,
      matchFilter: `!is_live & duration<=?${MAX_MINUTES * 60}`,
      playlistItems: '1', // a carousel post is a playlist: take the first item only
      socketTimeout: 20,
      retries: 3,
      ...(kind === 'audio'
        ? { format: 'bestaudio/best', extractAudio: true, audioFormat: 'mp3', audioQuality: 5 }
        : { format: VIDEO_FORMAT, mergeOutputFormat: 'mp4' }),
    };
    await ytdlp.run(url, flags, DOWNLOAD_TIMEOUT_MS);

    // yt-dlp exits normally but writes nothing when the length or size filters skip the video
    const [file] = listDownloads(dir, kind);
    if (!file) throw fail('unavailable');
    if (file.size > MAX_BYTES) throw fail('tooBig');

    const media = await finishMedia(kind)(fs.readFileSync(path.join(dir, file.name)));
    return { ...media, filename: `${path.basename(file.name, file.ext)}${media.ext}` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// kind: 'video' | 'audio'. Returns { buf, mimetype, filename, type } where type is 'video', 'audio' or 'image'
// and the file is something WhatsApp can show (MP4 H.264/AAC, MP3, JPEG or PNG).
// Throws .busy, .unavailable, .tooBig, .botCheck, .rateLimited, .timeout, .badMedia or .notReady for known problems.
const download = (url, kind) =>
  withSlot(() =>
    youtube.isYoutube(url)
      ? youtube.download(url, kind, { maxBytes: MAX_BYTES, finish: finishMedia(kind) })
      : downloadWithYtdlp(url, kind)
  );

// ---------- direct links ----------
// Dead links are dropped; no working link left means the media is unavailable
async function usable(items) {
  const alive = await verifyLinks(items);
  if (!alive.length) throw fail('unavailable');
  return alive;
}

// Returns { title, items: [{ label, url }] }. Throws the same known errors as download().
async function getLinks(url) {
  return withSlot(async () => {
    if (youtube.isYoutube(url)) {
      const result = await youtube.links(url);
      return { title: result.title, items: await usable(result.items) };
    }
    const info = await ytdlp.run(url, { dumpSingleJson: true, socketTimeout: 20 }, LINKS_TIMEOUT_MS);
    return { title: info.title || '', items: await usable(linksFromInfo(info)) };
  });
}

module.exports = { download, getLinks, isSupported, prepare, MAX_MINUTES, MAX_BYTES };
