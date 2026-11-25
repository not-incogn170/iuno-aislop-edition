// Every hour: checks each watched MyAnimeList title and tells the people watching it about
//   - a status change (not yet aired -> airing -> finished, publishing -> hiatus ...)
//   - an anime's broadcast day: "scheduled to air today" once the MAL broadcast time (Japan time) has passed
//   - MAL news whose headline mentions the title
// MAL API v2 has no episode list, so the broadcast reminder follows MAL's weekly schedule and
// can't know about a skipped week.
const mal = require('../lib/mal');
const antiban = require('../lib/antiban');
const log = require('../lib/log')('watchtracker');
const { sleep } = require('../lib/util');
const state = require('./state');
const { t } = require('./text');
const { WATCH_CHECK_INTERVAL_MS } = require('./config');
const { db, saveDb } = require('./db');

const MAX_NEWS_PER_CHECK = 3;
const REMIND_WINDOW_MIN = 6 * 60; // a broadcast older than this is not announced as "today"
const SEEN_KEEP = 30;

const toMinutes = (hhmm) => {
  const [h, m] = (hhmm || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};

// Is this anime's broadcast time today (Japan time) already past? Returns minutes since broadcast, or null.
function sinceBroadcast(entry, jst) {
  if (entry.kind !== 'anime' || entry.rawStatus !== 'currently_airing' || entry.broadcastDay !== jst.day) return null;
  const start = toMinutes(entry.broadcastTime);
  return start != null && jst.minutes >= start ? jst.minutes - start : null;
}

// What to remember about a title right now, so old news and a broadcast that already happened aren't announced.
// ready=false means the news feed was unreachable; the checker then sets the baseline silently on its first run.
async function snapshot(entry) {
  const jst = mal.jstNow();
  let seenNews = [];
  let ready = true;
  try {
    seenNews = mal.newsAbout(await mal.getFeed(), entry.titles).map((n) => n.url);
  } catch {
    ready = false;
  }
  return { ready, status: entry.rawStatus, reminded: sinceBroadcast(entry, jst) != null ? jst.date : null, seenNews };
}

async function notify(key, text) {
  for (const [jid, user] of Object.entries(db.users)) {
    if (!user.watch?.[key]) continue;
    await state.sock.sendMessage(jid, { text });
    await antiban.pause(3000, 8000);
  }
}

async function checkTitle(key, feed) {
  const known = db.mal[key];
  const entry = await mal.getDetails(known.kind, known.id, true);
  if (!entry) return;

  const jst = mal.jstNow();
  const announce = known.ready && known.status !== undefined; // older saved entries and failed baselines are set silently
  const messages = [];

  const statusChanged = known.status !== undefined && known.status !== entry.rawStatus;
  if (announce && statusChanged) {
    messages.push(t('wl_status', { title: entry.title, from: mal.pretty(known.status), to: entry.status, url: entry.url }));
  }

  const since = sinceBroadcast(entry, jst);
  if (since != null && known.reminded !== jst.date) {
    known.reminded = jst.date;
    if (announce && !statusChanged && since < REMIND_WINDOW_MIN) {
      messages.push(t('wl_airing', { title: entry.title, time: entry.broadcastTime, url: entry.url }));
    }
  }

  let matches = null;
  if (feed) {
    matches = mal.newsAbout(feed, entry.titles);
    if (announce) {
      const seen = new Set(known.seenNews || []);
      for (const n of matches.filter((x) => !seen.has(x.url)).slice(0, MAX_NEWS_PER_CHECK)) {
        messages.push(t('wl_news', { title: entry.title, headline: n.title, date: n.date || '-', excerpt: n.excerpt.slice(0, 140), url: n.url }));
      }
    }
  }

  // save first, so a failed send never repeats the same announcement forever
  known.title = entry.title;
  known.status = entry.rawStatus;
  if (matches) known.seenNews = [...new Set([...(known.seenNews || []), ...matches.map((n) => n.url)])].slice(-SEEN_KEEP);
  known.ready = known.ready || matches !== null;
  saveDb();

  for (const text of messages) {
    log.info(`notify ${key}`);
    await notify(key, text);
  }
}

let checking = false;
async function checkWatched() {
  if (checking || !state.sock || !mal.isConfigured()) return;
  checking = true;
  try {
    let feed = null;
    try {
      feed = await mal.getFeed(true);
    } catch (err) {
      log.error('news feed failed:', err.message); // status and broadcast checks still run
    }
    for (const key of Object.keys(db.mal || {})) {
      try {
        await checkTitle(key, feed);
      } catch (err) {
        log.error(`check failed for ${key}:`, err.message);
      }
      await sleep(700);
    }
  } finally {
    checking = false;
  }
}

let timer;
const startWatchTracker = () => {
  clearInterval(timer);
  timer = setInterval(checkWatched, WATCH_CHECK_INTERVAL_MS);
};
const stopWatchTracker = () => clearInterval(timer);

module.exports = { startWatchTracker, stopWatchTracker, snapshot };
