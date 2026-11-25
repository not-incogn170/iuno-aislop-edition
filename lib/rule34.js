// rule34.xxx tag search. It knows nothing about WhatsApp or users.
// Needs an account: put R34_API_KEY and R34_USER_ID in .env (site Options > API Credentials).
const axios = require('axios');
const { fail } = require('./errors');

const API = 'https://api.rule34.xxx/index.php';
const USER_AGENT = 'WhatsAppMangaBot/1.1';
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_TAGS = 6;
const FETCH_LIMIT = 100;

// Anything that points at minors is blocked, both in the search terms and in the tags of every result.
// Adult mode does not switch this off.
const BLOCKED_TERMS = [
  'loli', 'lolicon', 'shota', 'shotacon', 'child', 'children', 'kid', 'kids', 'toddler', 'baby', 'infant',
  'underage', 'under_age', 'minor', 'preteen', 'pre-teen', 'young', 'younger', 'teen', 'schoolgirl', 'school_girl',
  'schoolboy', 'cub', 'child_porn', 'cp',
];
const BLOCKED_RE = new RegExp(`(^|[_\\-])(${BLOCKED_TERMS.map((t) => t.replace(/[-_]/g, '[-_]')).join('|')})($|[_\\-])`, 'i');

const isBlockedTag = (tag) => BLOCKED_RE.test(tag);


// "tag1 tag2", "tag1+tag2" or "tag1,tag2" -> clean tag list. Throws .blocked if a term is on the blocklist.
function cleanTags(input) {
  const tags = String(input || '')
    .toLowerCase()
    .split(/[\s+,]+/)
    .filter((t) => !/^[-~]/.test(t) && !t.startsWith('rating:')) // no operators: negation and rating are set here
    .map((t) => t.replace(/[^a-z0-9_()'!.\-:]/g, ''))
    .filter(Boolean)
    .slice(0, MAX_TAGS);
  if (tags.some(isBlockedTag)) throw fail('blocked');
  return tags;
}

// `count` random posts for the tags, or [] when nothing matches
async function searchRule34(input, count = 3) {
  const key = process.env.R34_API_KEY;
  const user = process.env.R34_USER_ID;
  if (!key || !user) throw fail('notConfigured', 'R34_API_KEY or R34_USER_ID missing');

  const tags = cleanTags(input);
  if (!tags.length) return [];

  // Only the user's tags go in the query: rule34.xxx limits how many tags a search may have, and extra "-tag" terms
  // count towards that limit (2 tags + 8 exclusions made searches fail). Blocked posts are removed from the results below.
  const { data } = await axios.get(API, {
    timeout: 20000,
    headers: { 'User-Agent': USER_AGENT },
    params: {
      page: 'dapi',
      s: 'post',
      q: 'index',
      json: 1,
      limit: FETCH_LIMIT,
      pid: 0,
      tags: tags.join(' '),
      api_key: key,
      user_id: user,
    },
  });

  const posts = (Array.isArray(data) ? data : [])
    .filter((p) => p && p.file_url && /^https:\/\/([\w-]+\.)*rule34\.xxx\//i.test(p.file_url))
    .filter((p) => !String(p.tags || '').split(/\s+/).some(isBlockedTag));

  for (let i = posts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [posts[i], posts[j]] = [posts[j], posts[i]];
  }
  return posts.slice(0, count).map((p) => ({
    id: p.id,
    url: p.file_url,
    score: p.score,
    tags: String(p.tags || '').split(/\s+/).filter(Boolean),
  }));
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' };

async function downloadPost(post) {
  const ext = (post.url.split('?')[0].split('.').pop() || '').toLowerCase();
  const res = await axios.get(post.url, {
    responseType: 'arraybuffer',
    timeout: 45000,
    maxContentLength: MAX_BYTES,
    maxBodyLength: MAX_BYTES,
    headers: { 'User-Agent': USER_AGENT, Referer: 'https://rule34.xxx/' },
  });
  return { buf: Buffer.from(res.data), mimetype: MIME[ext] || res.headers['content-type'] || 'application/octet-stream', filename: `r34-${post.id}.${ext}` };
}

module.exports = { searchRule34, downloadPost, cleanTags, isBlockedTag };
