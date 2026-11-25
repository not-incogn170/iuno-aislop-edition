// Handles one incoming message: who sent it, are they allowed, rate limit, then run the command.
const antiban = require('../lib/antiban');
const log = require('../lib/log')('handler');
const commands = require('./commands');
const state = require('./state');
const { t } = require('./text');
const { PREFIX } = require('./config');
const { db, saveDb, userOf } = require('./db');
const { idDigits, isOwnerId, isGroup } = require('./access');
const { send, sendButtons, sendAudioSticker } = require('./send');
const { unwrap, textOf } = require('./messages');
const { commandFromButton } = require('./buttons');

// The sender's ids. Group messages and LID accounts keep the phone number in different fields.
function senderIds(m) {
  const k = m.key;
  if (k.fromMe) return [state.sock.user?.id];
  if (isGroup(k.remoteJid)) return [k.participant, k.participantPn, k.participantAlt];
  return [k.remoteJid, k.remoteJidAlt, k.senderPn, k.participantPn];
}

// The `msg` object commands work with
function buildContext(m, { from, sender, isOwner, body }) {
  // A tapped button's response can't be quoted reliably, so replies to it are sent unquoted
  const quoted = commandFromButton(unwrap(m.message)) ? undefined : m;
  return {
    from,
    sender,
    isOwner,
    body,
    name: m.pushName || '',
    raw: m,
    mentions: unwrap(m.message)?.extendedTextMessage?.contextInfo?.mentionedJid || [],
    reply: (content, opts) => send(from, content, opts, quoted),
    replyWithButtons: (text, items, footer) => sendButtons(from, text, items, quoted, footer),
    replyAudioSticker: (pack) => sendAudioSticker(from, pack, quoted),
  };
}

async function handleMessage(m) {
  const body = textOf(m).trim();
  if (!body.startsWith(PREFIX)) return;
  const from = m.key.remoteJid;

  // Commands typed from the bot's own number only work if that number is an owner
  if (m.key.fromMe && !isOwnerId(state.sock.user?.id)) return;

  const ids = senderIds(m).filter(Boolean);
  const isOwner = ids.some(isOwnerId);
  const sender = ids[0] || from;

  if (!isOwner) {
    if (!db.settings.public) return;
    if (ids.some((id) => db.settings.banned.includes(idDigits(id)))) return;
  }
  if (!db.users[from]) {
    userOf(from);
    saveDb();
  }

  const [name, ...args] = body.slice(PREFIX.length).trim().split(/\s+/);
  const command = name.toLowerCase();
  const handler = commands[command];
  if (!handler) return;

  const msg = buildContext(m, { from, sender, isOwner, body });
  const limit = antiban.checkCommand(sender, command, isOwner);
  if (!limit.ok) {
    log.debug(`rate limited: ${command} from ${sender}`);
    if (limit.notify) await msg.reply(t('slow_down', { seconds: limit.waitS }));
    return;
  }

  const startedAt = Date.now();
  log.debug(`${PREFIX}${command} ${args.join(' ')} from ${sender} in ${from}`);
  try {
    await handler(msg, args);
    log.debug(`${PREFIX}${command} done in ${Date.now() - startedAt}ms`);
  } catch (err) {
    if (err.blocked) return msg.reply(t('blocked'));
    if (err.sourceDown || err.notFound) {
      log.error(`${PREFIX}${command} failed:`, err.message);
      return msg.reply(t(err.notFound ? 'manga_not_found' : 'source_down'));
    }
    log.error(`${PREFIX}${command} failed:`, err.response?.data || err.stack || err.message);
    await msg.reply(t('error_generic'));
  }
}

module.exports = { handleMessage };
