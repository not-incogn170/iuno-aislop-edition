// Picks direct media links from yt-dlp's description of a page, and drops links that are obviously dead.
// Pure parsing plus one HEAD request per link; knows nothing about WhatsApp.
const IMAGE_EXT = /^(jpe?g|png|webp|gif|avif)$/i;
const MAX_ENTRIES = 5; // photo/video carousels: look at the first few items only
const MAX_ITEMS = 8;
const CHECK_TIMEOUT_MS = 8000;

// A real file on https (not an HLS/DASH playlist, storyboard sprite sheet or DRM-protected stream)
const isDirect = (f) =>
  !!f && !!f.url && /^https:\/\//i.test(f.url) && /^https?$/i.test(f.protocol || 'https') &&
  !f.has_drm && f.ext !== 'mhtml' && !/storyboard/i.test(f.format_note || '');

const unknown = (c) => !c || c === 'unknown';
const plays = {
  video: (f) => unknown(f.vcodec) || /^(avc|h264)/i.test(f.vcodec), // what WhatsApp plays inline
  audio: (f) => unknown(f.acodec) || /^(mp4a|aac|mp3)/i.test(f.acodec),
};
const playsInline = (f) => f.ext === 'mp4' && plays.video(f) && plays.audio(f);
const playsAsAudio = (f) => /^(m4a|mp3|aac|mp4)$/i.test(f.ext || '') && plays.audio(f);

const byQuality = (a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0);
const byBitrate = (a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0);
const pick = (list, fits, order) => [...list].sort((a, b) => fits(b) - fits(a) || order(a, b))[0];

const fmtSize = (bytes) => {
  if (!bytes) return '';
  return bytes >= 1048576 ? ` (${(bytes / 1048576).toFixed(1)} MB)` : ` (${Math.round(bytes / 1024)} KB)`;
};
const fmtQuality = (f = {}) => `${f.height ? `${f.height}p ` : ''}${f.ext || ''}`.trim();

// Links for one video/photo
function itemsOf(info, prefix = '') {
  const formats = (info.formats || []).filter(isDirect);
  const combined = formats.filter((f) => f.vcodec !== 'none' && f.acodec !== 'none');
  const videoOnly = formats.filter((f) => f.vcodec !== 'none' && f.acodec === 'none').sort(byQuality);
  const audioOnly = formats.filter((f) => f.vcodec === 'none' && f.acodec !== 'none');

  const items = [];
  const add = (label, f) => f && items.push({ label: `${prefix}${label}${fmtSize(f.filesize || f.filesize_approx)}`, url: f.url });

  const best = [...combined].sort(byQuality)[0];
  const safe = pick(combined, playsInline, byQuality); // MP4 with H.264 + AAC, best of those
  if (safe) {
    add(`Video + sound, ${fmtQuality(safe)}`, safe);
    // A sharper version exists but may be WebM/VP9: still offered, clearly marked
    if (best !== safe && (best.height || 0) > (safe.height || 0)) add(`Higher quality, ${fmtQuality(best)} (may not play in WhatsApp)`, best);
  }
  // Some sites only offer their top resolutions without sound; the person can merge them
  if (videoOnly[0] && (videoOnly[0].height || 0) > (best?.height || 0)) {
    add(`Best quality video only, ${fmtQuality(videoOnly[0])}`, videoOnly[0]);
  }
  const audio = audioOnly.length ? pick(audioOnly, playsAsAudio, byBitrate) : null;
  if (audio) add(`Audio only${audio.ext ? `, ${audio.ext}` : ''}`, audio);

  // Photo posts and single-file pages have no format list
  if (!items.length && isDirect({ url: info.url, protocol: info.protocol })) {
    add(IMAGE_EXT.test(info.ext || '') ? 'Image' : 'Media', { url: info.url, filesize: info.filesize, filesize_approx: info.filesize_approx });
  }
  return items;
}

// Returns [{ label, url }], best first, without duplicates
function linksFromInfo(info) {
  const entries = (info.entries || []).filter(Boolean).slice(0, MAX_ENTRIES);
  const all = entries.length
    ? entries.flatMap((entry, i) => itemsOf(entry, `#${i + 1} `))
    : itemsOf(info);
  const seen = new Set();
  return all.filter((i) => !seen.has(i.url) && seen.add(i.url)).slice(0, MAX_ITEMS);
}

// Removes links that answer "gone" or turn out to be a playlist or web page instead of a file.
// A link that cannot be checked (blocked HEAD, network error) is kept: it may still open for the person.
async function verifyLinks(items) {
  const axios = require('axios');
  const checked = await Promise.all(
    items.map(async (item) => {
      try {
        const res = await axios.head(item.url, {
          timeout: CHECK_TIMEOUT_MS,
          maxRedirects: 5,
          validateStatus: () => true,
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36' },
        });
        const type = String(res.headers?.['content-type'] || '');
        if (res.status === 404 || res.status === 410) return null;
        if (res.status < 400 && /mpegurl|dash\+xml|text\/html|application\/json/i.test(type)) return null;
      } catch {
        // keep it
      }
      return item;
    })
  );
  return checked.filter(Boolean);
}

module.exports = { linksFromInfo, verifyLinks, isDirect };
