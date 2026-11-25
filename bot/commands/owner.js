// Owner-only commands: /s stats, /bc broadcast, /b ban, /ub unban, /bl ban list, /md public or private mode
const antiban = require('../../lib/antiban');
const { t } = require('../text');
const state = require('../state');
const { ALLOW_ADULT, OWNER_NUMBERS } = require('../config');
const { db, saveDb } = require('../db');
const { idDigits, isGroup } = require('../access');
const { getServerInfo } = require('../../lib/sysinfo');

// Wraps a command so that only owners can run it
const ownerOnly = (handler) => (msg, args) => (msg.isOwner ? handler(msg, args) : msg.reply(t('owner_only')));
const modeName = () => (db.settings.public ? 'public' : 'private');

module.exports = {
  s: ownerOnly(async (msg) => {
    const chats = Object.keys(db.users);
    await msg.reply(
      t('stats', {
        chats: chats.length,
        groups: chats.filter(isGroup).length,
        tracked: Object.keys(db.manga).length,
        banned: db.settings.banned.length,
        mode: modeName(),
        adult_mode: ALLOW_ADULT ? 'enabled' : 'owner only',
        ...getServerInfo(),
      })
    );
  }),

  bc: ownerOnly(async (msg, args) => {
    const text = args.join(' ');
    if (!text) return msg.reply(t('usage_broadcast'));

    const targets = Object.keys(db.users);
    await msg.reply(t('broadcast_start', { count: targets.length }));
    let ok = 0;
    for (const jid of targets) {
      try {
        await state.sock.sendMessage(jid, { text: t('broadcast_msg', { text }) });
        ok++;
      } catch {} // skip chats that can't be reached
      await antiban.pause(3000, 8000); // bursts to many chats look like spam
    }
    await msg.reply(t('broadcast_done', { ok, count: targets.length }));
  }),

  b: ownerOnly(async (msg) => {
    const targets = [...new Set(msg.mentions.map(idDigits).filter(Boolean))];
    if (!targets.length) return msg.reply(t('usage_ban'));
    if (targets.some((d) => OWNER_NUMBERS.includes(d))) return msg.reply(t('ban_owner'));
    for (const d of targets) if (!db.settings.banned.includes(d)) db.settings.banned.push(d);
    saveDb();
    await msg.reply(t('banned', { number: targets.join(', ') }));
  }),

  ub: ownerOnly(async (msg, args) => {
    const targets = [...new Set([...msg.mentions, args[0]].map(idDigits).filter(Boolean))];
    if (!targets.length) return msg.reply(t('usage_unban'));
    db.settings.banned = db.settings.banned.filter((x) => !targets.includes(x));
    saveDb();
    await msg.reply(t('unbanned', { number: targets.join(', ') }));
  }),

  bl: ownerOnly(async (msg) => {
    const { banned } = db.settings;
    await msg.reply(banned.length ? t('banlist', { list: banned.join('\n') }) : t('banlist_empty'));
  }),

  md: ownerOnly(async (msg, args) => {
    if (!['public', 'private'].includes(args[0])) return msg.reply(t('mode_status', { mode: modeName() }));
    db.settings.public = args[0] === 'public';
    saveDb();
    await msg.reply(t('mode_set', { mode: args[0] }));
  }),
};
