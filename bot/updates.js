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
  if (previousId) await notifyFollowers(mangaId, latest);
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
      await sleep(sources.checkDelayMs(mangaId));
    }
  } finally {
    checking = false;
  }
}

// tells the chat that ran the update command that the bot is back
async function sendUpdateNotice() {
  const notice = db.settings.updateNotice;
  if (!notice) return;
  delete db.settings.updateNotice;
  saveDb();
  try {
    await state.sock.sendMessage(notice.jid, { text: t('update_done', notice) });
  } catch (e) {
    log.error('could not send the update notice:', e.message);
  }
}

let timer;
const startUpdates = () => {
  clearInterval(timer);
  timer = setInterval(checkUpdates, UPDATE_CHECK_INTERVAL_MS);
  startWatchTracker();
  sendUpdateNotice();
};
const stopUpdates = () => {
  clearInterval(timer);
  stopWatchTracker();
};

module.exports = { startUpdates, stopUpdates };
