// /wl add | remove | list: watched MyAnimeList titles get a message on a status change,
// on an anime's broadcast day, and when MAL news mentions them
const mal = require('../../lib/mal');
const { t } = require('../text');
const { db, saveDb, userOf } = require('../db');
const { MAX_WATCHED } = require('../config');
const { guard } = require('../malguard');
const { snapshot } = require('../watchtracker');

const KINDS = ['anime', 'manga'];
const takeKind = (args) => (KINDS.includes((args[0] || '').toLowerCase()) ? args.shift().toLowerCase() : 'anime');

async function add(msg, user, args) {
  const kind = takeKind(args);
  const query = args.join(' ').trim();
  if (!query) return msg.reply(t('usage_wl'));
  if (!/^\d+$/.test(query) && query.length < 3) return msg.reply(t('mal_query_short'));
  if (Object.keys(user.watch).length >= MAX_WATCHED) return msg.reply(t('wl_limit', { max: MAX_WATCHED }));

  const entry = await mal.find(kind, query);
  if (!entry) return msg.reply(t('no_results'));
  const key = `${kind}:${entry.id}`;
  user.watch[key] = entry.title;
  db.mal[key] ??= { kind, id: entry.id, title: entry.title, ...(await snapshot(entry)) };
  saveDb();
  await msg.reply(t(kind === 'anime' ? 'wl_added_anime' : 'wl_added_manga', { title: entry.title }));
}

async function remove(msg, user, args) {
  const given = KINDS.includes((args[0] || '').toLowerCase());
  const id = given ? args[1] : args[0];
  const kinds = given ? [args[0].toLowerCase()] : KINDS;
  const key = id && kinds.map((k) => `${k}:${id}`).find((k) => user.watch[k]);
  if (!key) return msg.reply(t('wl_not_found'));
  const title = user.watch[key];
  delete user.watch[key];
  if (!Object.values(db.users).some((u) => u.watch?.[key])) delete db.mal[key]; // nobody watches it anymore
  saveDb();
  await msg.reply(t('wl_removed', { title }));
}

module.exports = {
  wl: guard(async (msg, args) => {
    const [sub, ...rest] = args;
    const user = userOf(msg.from);
    user.watch ??= {};

    if (sub === 'list') {
      const entries = Object.entries(user.watch);
      if (!entries.length) return msg.reply(t('wl_empty'));
      return msg.reply(entries.map(([key, title], i) => { const [kind, id] = key.split(':'); return t('wl_item', { n: i + 1, title, kind, id }); }).join('\n\n'));
    }
    if (sub === 'add') return add(msg, user, rest);
    if (sub === 'remove' && rest.length) return remove(msg, user, rest);
    await msg.reply(t('usage_wl'));
  }),
};
