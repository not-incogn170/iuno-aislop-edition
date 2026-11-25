// /f add | remove | list: favorites get a message when a new chapter comes out
const sources = require('../../lib/sources');
const { t } = require('../text');
const { db, saveDb, userOf } = require('../db');
const { ratingsFor, trackingRatings } = require('../access');

async function add(msg, user, id) {
  const manga = await sources.getManga(id, ratingsFor(msg));
  id = manga.id; // the id as the source reports it
  user.favs[id] = manga.title;
  if (!db.manga[id]) {
    // remember the latest chapter now, so old chapters aren't announced as new
    const latest = await sources.getLatestChapter(id, 'en', trackingRatings());
    db.manga[id] = { lastChapterId: latest?.id ?? null, rating: manga.contentRating };
  }
  saveDb();
  await msg.reply(t('fav_added', { title: user.favs[id] }));
}

async function remove(msg, user, id) {
  if (!user.favs[id]) return msg.reply(t('fav_not_found'));
  const title = user.favs[id];
  delete user.favs[id];
  if (!Object.values(db.users).some((u) => u.favs[id])) delete db.manga[id]; // nobody follows it anymore
  saveDb();
  await msg.reply(t('fav_removed', { title }));
}

module.exports = {
  async f(msg, args) {
    const [sub, id] = args;
    const user = userOf(msg.from);

    if (sub === 'list') {
      const entries = Object.entries(user.favs);
      if (!entries.length) return msg.reply(t('fav_empty'));
      return msg.reply(entries.map(([mid, title], i) => t('fav_item', { n: i + 1, title, id: mid })).join('\n\n'));
    }
    if (sub === 'add' && id) return add(msg, user, id);
    if (sub === 'remove' && id) return remove(msg, user, id);
    await msg.reply(t('usage_fav'));
  },
};
