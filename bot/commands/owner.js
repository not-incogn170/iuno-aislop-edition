const antiban = require('../../lib/antiban');
const { t } = require('../text');
const state = require('../state');
const { ALLOW_ADULT, OWNER_NUMBERS } = require('../config');
const { db, saveDb } = require('../db');
const { idDigits, isGroup, isOwnerId } = require('../access');
const { unwrap } = require('../messages');
const { getServerInfo } = require('../../lib/sysinfo');
const selfupdate = require('../../lib/selfupdate');
const log = require('../../lib/log')('owner');

const ownerOnly = (handler) => (msg, args) => (msg.isOwner ? handler(msg, args) : msg.reply(t('owner_only')));
const idsOf = (p) => [p.id, p.lid, p.jid, p.phoneNumber, p.phone_number].filter(Boolean);
const matches = (p, jid) => {
  const d = idDigits(jid);
  return !!d && idsOf(p).some((x) => idDigits(x) === d);
};
const isAdmin = (p) => p.admin === 'admin' || p.admin === 'superadmin';

function kickTargets(msg) {
  const ctx = unwrap(msg.raw.message)?.extendedTextMessage?.contextInfo;
  return [...new Set([...msg.mentions, ctx?.participant].filter(Boolean))];
}

async function kickMembers(msg) {
  if (!isGroup(msg.from)) return msg.reply(t('kick_group_only'));
  const targets = kickTargets(msg);
  if (!targets.length) return msg.reply(t('usage_kick'));

  const meta = await state.sock.groupMetadata(msg.from);
  const me = state.sock.user || {};
  const botMember = meta.participants.find((p) => [me.id, me.lid].some((x) => x && matches(p, x)));
  if (!botMember || !isAdmin(botMember)) return msg.reply(t('kick_not_admin'));

  const kicked = [];
  const skipped = [];
  for (const jid of targets) {
    const member = meta.participants.find((p) => matches(p, jid));
    if (!member) skipped.push(t('kick_not_member', { number: idDigits(jid) }));
    else if (matches(member, me.id) || (me.lid && matches(member, me.lid))) skipped.push(t('kick_self'));
    else if (idsOf(member).some(isOwnerId)) skipped.push(t('kick_owner'));
    else {
      try {
        const [res] = await state.sock.groupParticipantsUpdate(msg.from, [member.id], 'remove');
        if (res && String(res.status) !== '200') throw new Error(`status ${res.status}`);
        kicked.push(idDigits(member.phoneNumber || member.jid || member.id));
      } catch {
        skipped.push(t('kick_failed', { number: idDigits(member.phoneNumber || member.jid || member.id) }));
      }
      await antiban.pause(1000, 3000);
    }
  }

  const lines = [];
  if (kicked.length) lines.push(t('kicked', { number: kicked.join(', ') }));
  lines.push(...skipped);
  await msg.reply(lines.join('\n'));
}

let updating = false;
async function updateBot(msg) {
  if (updating) return msg.reply(t('update_busy'));
  updating = true;
  try {
    await msg.status(t('update_start'));
    const result = await selfupdate.update();
    if (!result.updated) return await msg.reply(t('update_none'));
    const auto = selfupdate.canRestart();
    await msg.reply(t(auto ? 'update_restart' : 'update_manual', result));
    if (auto) {
      // remembered on disk so the restarted bot can report back
      db.settings.updateNotice = { jid: msg.from, ...result };
      saveDb();
      selfupdate.restart();
    }
  } catch (e) {
    log.error('update failed:', e.message);
    await msg.fail(t('update_fail', { error: e.message.slice(-600) }));
  } finally {
    updating = false;
  }
}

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
    await msg.status(t('broadcast_start', { count: targets.length }));
    let ok = 0;
    for (const jid of targets) {
      try {
        await state.sock.sendMessage(jid, { text: t('broadcast_msg', { text }) });
        ok++;
      } catch {}
      await antiban.pause(3000, 8000);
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

  k: ownerOnly(kickMembers),

  update: ownerOnly(updateBot),
};
