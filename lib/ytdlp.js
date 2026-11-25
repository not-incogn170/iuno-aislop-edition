// yt-dlp (through youtube-dl-exec): finds or downloads the binary, keeps it updated and runs it.
// Used for every site except YouTube. Needs Python 3.9+ on Linux/macOS; ffmpeg is installed automatically.
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { works, loadPackage, memo, loadFfmpeg, notReady } = require('./deps');
const { fail } = require('./errors');
const log = require('./log')('ytdlp');

const PACKAGE = 'youtube-dl-exec';
const WIN = process.platform === 'win32';
const BINARY_NAMES = ['yt-dlp', 'yt-dlp.exe', 'youtube-dl.exe'];
const BINARY_URL = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${WIN ? 'yt-dlp.exe' : 'yt-dlp'}`;
const COOKIES_FILE = path.join(__dirname, '..', 'cookies.txt'); // optional: a logged-in session for yt-dlp
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const BOT_CHECK_RE = /not a bot/i;
const UNAVAILABLE_RE =
  /private video|video unavailable|not available|unsupported url|login required|requires login|members-only|has been removed|age-restricted|confirm your age|no video could be found|sign in|geo.?restrict|in your country|copyright|no video formats|does not exist|HTTP Error (?:404|410)/i;
const RATE_LIMIT_RE = /HTTP Error 429|too many requests|rate.?limit/i;

// ---------- setup ----------
function packageDir(name) {
  let dir = path.dirname(require.resolve(name));
  while (!fs.existsSync(path.join(dir, 'package.json')) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  return dir;
}

// npm may skip the package's postinstall step, which leaves no binary. Find it, or download it from yt-dlp's releases.
async function ensureBinary() {
  const binDir = path.join(packageDir(PACKAGE), 'bin');
  const found = BINARY_NAMES.map((n) => path.join(binDir, n)).find((p) => fs.existsSync(p));
  if (found) return found;

  const target = path.join(binDir, WIN ? 'yt-dlp.exe' : 'yt-dlp');
  log.info('yt-dlp binary not found, downloading it...');
  try {
    const { data } = await axios.get(BINARY_URL, { responseType: 'arraybuffer', timeout: 120000 });
    if (data.byteLength < 1024 * 1024) throw new Error('downloaded file is too small');
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(`${target}.tmp`, Buffer.from(data), { mode: 0o755 });
    fs.renameSync(`${target}.tmp`, target);
  } catch (e) {
    fs.rmSync(`${target}.tmp`, { force: true });
    throw notReady(`Could not download yt-dlp: ${e.message}`);
  }
  return target;
}

const hasPython = async () => (await works('python3', '--version')) || (await works('python', '--version'));

function scheduleUpdates(module, binary) {
  const update = () => module.update(binary).catch((e) => log.error('update failed:', e.message));
  update();
  setInterval(update, UPDATE_INTERVAL_MS).unref();
}

const load = memo(async () => {
  const module = await loadPackage(PACKAGE);
  const binary = await ensureBinary();
  if (!(await works(binary, '--version'))) {
    const python = WIN || (await hasPython());
    throw notReady(python ? 'yt-dlp does not run on this machine' : 'Python 3.9+ is required for the downloader');
  }
  if (typeof module.update === 'function') scheduleUpdates(module, binary);
  return module.create(binary);
});

// Call once at startup so the first download isn't slow
const prepare = () => Promise.all([load(), loadFfmpeg()]);

// ---------- running ----------
// Runs yt-dlp on `url`. Known failures are thrown as .botCheck, .unavailable, .rateLimited or .timeout errors.
async function run(url, flags, timeoutMs) {
  const [youtubedl, ffmpeg] = await prepare();
  const base = {
    noPlaylist: true,
    noWarnings: true,
    jsRuntimes: `node:${process.execPath}`, // yt-dlp only uses Node when told to
    ...(fs.existsSync(COOKIES_FILE) && { cookies: COOKIES_FILE }),
    ...(ffmpeg !== 'ffmpeg' && { ffmpegLocation: ffmpeg }),
  };
  try {
    return await youtubedl(url, { ...base, ...flags }, { timeout: timeoutMs });
  } catch (e) {
    const output = `${e.stderr || ''} ${e.message}`;
    log.error('yt-dlp error:', output.trim().slice(-500));
    if (e.timedOut) throw fail('timeout');
    if (RATE_LIMIT_RE.test(output)) throw fail('rateLimited');
    if (BOT_CHECK_RE.test(output)) throw fail('botCheck');
    if (UNAVAILABLE_RE.test(output)) throw fail('unavailable');
    throw e;
  }
}

module.exports = { prepare, run };
