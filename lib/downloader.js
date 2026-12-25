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

const SITES = [
  'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch',
  'twitter.com', 'x.com', 'reddit.com', 'redd.it', 'pinterest.com', 'pin.it', 'soundcloud.com',
  'vimeo.com', 'threads.net', 'threads.com', 'twitch.tv', 'dailymotion.com', 'snapchat.com', 'bilibili.com',
];

const VIDEO_FORMAT = 'bv*+ba/b';
// highest resolution and fps first; H.264/AAC only breaks ties, to avoid re-encoding
const VIDEO_SORT = 'res,fps,vcodec:h264,acodec:aac';

const EXTENSIONS = {
  video: ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.avi', '.flv', '.ts'],
  audio: ['.mp3', '.m4a', '.aac', '.opus', '.ogg', '.wav', '.flac'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'],
};
const PICK_ORDER = { video: ['video', 'image'], audio: ['audio'] };

function isSupported(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) && SITES.some((d) => hostname === d || hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

async function prepare() {
  const backends = { 'yt-dlp': ytdlp.prepare, 'btch-downloader': youtube.prepare };
  await Promise.all(
    Object.entries(backends).map(([name, start]) => start().catch((e) => log.error(`${name} not ready:`, e.message)))
  );
}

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
      playlistItems: '1',
      socketTimeout: 20,
      retries: 3,
      ...(kind === 'audio'
        ? { format: 'bestaudio/best', extractAudio: true, audioFormat: 'mp3', audioQuality: 0 }
        : { format: VIDEO_FORMAT, formatSort: VIDEO_SORT, mergeOutputFormat: 'mp4' }),
    };
    await ytdlp.run(url, flags, DOWNLOAD_TIMEOUT_MS);

    const [file] = listDownloads(dir, kind);
    if (!file) throw fail('unavailable');
    if (file.size > MAX_BYTES) throw fail('tooBig');

    const media = await finishMedia(kind)(fs.readFileSync(path.join(dir, file.name)));
    return { ...media, filename: `${path.basename(file.name, file.ext)}${media.ext}` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const download = (url, kind) =>
  withSlot(() =>
    youtube.isYoutube(url)
      ? youtube.download(url, kind, { maxBytes: MAX_BYTES, finish: finishMedia(kind) })
      : downloadWithYtdlp(url, kind)
  );

async function usable(items) {
  const alive = await verifyLinks(items);
  if (!alive.length) throw fail('unavailable');
  return alive;
}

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
