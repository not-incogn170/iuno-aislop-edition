// Checks every 30 minutes whether a favorited manga (any source) has a new chapter and tells the people following it.
// Also starts the MyAnimeList watchlist checker (see watchtracker.js).
const sources = require('../lib/sources');
const antiban = require('../lib/antiban');
const log = require('../lib/log')('updates');
const { sleep } = require('../lib/util');
const state = require('./state');
const { t } = require('./text');
const { UPDATE_CHECK_INTERVAL_MS } = require('./config');
const { db, saveDb } = require('./db');
const { ratingOk, trackingRatings } = require('./access');
const { chapterVars } = require('./format');
const { startWatchTracker, stopWatchTracker } = require('./watchtracker');


async function notifyFollowers(mangaId, chapter) {
  for (const [jid, user] of Object.entries(db.users)) {
    if (!user.favs[mangaId] || !ratingOk(jid, db.manga[mangaId].rating)) continue;
    await state.sock.sendMessage(jid, { text: t('new_chapter', { manga: user.favs[mangaId], ...chapterVars(chapter) }) });
    await antiban.pause(3000, 8000);
  }
}

async function checkManga(mangaId) {
  const latest = await sources.getLatestChapter(mangaId, 'en', trackingRatings());
  const previousId = db.manga[mangaId].lastChapterId;
  if (!latest || latest.id === previousId) return;

  log.info(`new chapter for ${mangaId}: ${latest.id}`);
  db.manga[mangaId].lastChapterId = latest.id;
  saveDb();
  if (previousId) await notifyFollowers(mangaId, latest); // no previous chapter means it was just added
}

let checking = false;
async function checkUpdates() {
  if (checking) return;
  checking = true;
  try {
    for (const mangaId of Object.keys(db.manga)) {
      try {
        await checkManga(mangaId);
      } catch (err) {
        log.error(`check failed for ${mangaId}:`, err.message);
      }
      await sleep(sources.checkDelayMs(mangaId)); // stay well under each site's rate limits
    }
  } finally {
    checking = false;
  }
}

let timer;
const startUpdates = () => {
  clearInterval(timer);
  timer = setInterval(checkUpdates, UPDATE_CHECK_INTERVAL_MS);
  startWatchTracker();
};
const stopUpdates = () => {
  clearInterval(timer);
  stopWatchTracker();
};

module.exports = { startUpdates, stopUpdates };
