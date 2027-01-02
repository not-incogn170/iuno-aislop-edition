const log = require('./log')('antiban');
const { sleep } = require('./util');

const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const cfg = {
  enabled: process.env.ANTIBAN !== 'false',
  minGapMs: num('ANTIBAN_MIN_GAP_MS', 1200),
  maxGapMs: num('ANTIBAN_MAX_GAP_MS', 3200),
  maxPerHour: num('ANTIBAN_MAX_PER_HOUR', 400),
  cmdPerMinute: num('ANTIBAN_CMD_PER_MIN', 12),
  heavyCooldownMs: num('ANTIBAN_HEAVY_COOLDOWN_S', 20) * 1000,
  maxMessageAgeS: num('ANTIBAN_MAX_MESSAGE_AGE_S', 90),
};

const HEAVY = new Set(['pa', 'p', 'dl', 'mp3', 'dlink', 'r34', 'st', 'toimg', 'brat', 'sauce']);

const between = (min, max) => Math.round(min + Math.random() * (max - min));
const pause = (min, max) => sleep(between(min, max));

let tail = Promise.resolve();
const sentAt = [];

const isMedia = (content) => !!content && typeof content === 'object' && !content.text && !content.react;

async function waitForHourlyCapacity() {
  for (;;) {
    const cutoff = Date.now() - 3600 * 1000;
    while (sentAt.length && sentAt[0] < cutoff) sentAt.shift();
    if (sentAt.length < cfg.maxPerHour) return;
    const wait = Math.min(sentAt[0] + 3600 * 1000 - Date.now() + 1000, 60000);
    log.warn(`Hourly send cap (${cfg.maxPerHour}) reached, waiting ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
}

async function showTyping(sock, jid, content) {
  try {
    const length = typeof content?.text === 'string' ? content.text.length : 0;
    const ms = isMedia(content) ? between(700, 1500) : Math.min(Math.max(length * 30, 600), 3500) + between(0, 400);
    await sock.sendPresenceUpdate('composing', jid);
    await sleep(ms);
    await sock.sendPresenceUpdate('paused', jid);
  } catch {}
}

function enqueue(sock, jid, content, send) {
  if (!cfg.enabled) return send();
  const run = tail.then(async () => {
    await waitForHourlyCapacity();
    await showTyping(sock, jid, content);
    try {
      return await send();
    } finally {
      sentAt.push(Date.now());
    }
  });
  const gap = between(cfg.minGapMs, cfg.maxGapMs) + (isMedia(content) ? between(800, 2000) : 0);
  tail = run.catch(() => {}).then(() => sleep(gap));
  return run;
}

function guardSocket(sock) {
  const raw = sock.sendMessage.bind(sock);
  sock.sendMessage = (jid, content, options) => enqueue(sock, jid, content, () => raw(jid, content, options));
}

function isStale(m) {
  if (!cfg.enabled) return false;
  const ts = Number(m.messageTimestamp);
  return !!ts && Date.now() / 1000 - ts > cfg.maxMessageAgeS;
}

function readLater(sock, key) {
  const delay = cfg.enabled ? between(800, 3000) : 0;
  setTimeout(() => sock.readMessages([key]).catch(() => {}), delay).unref?.();
}

const users = new Map();

function checkCommand(sender, cmd, isOwner) {
  if (!cfg.enabled || isOwner) return { ok: true };
  const now = Date.now();
  const u = users.get(sender) || { times: [], heavyAt: 0, warnedAt: 0 };
  users.set(sender, u);

  u.times = u.times.filter((x) => now - x < 60000);
  const heavy = HEAVY.has(cmd);
  let waitMs = 0;
  if (u.times.length >= cfg.cmdPerMinute) waitMs = 60000 - (now - u.times[0]);
  if (heavy && now - u.heavyAt < cfg.heavyCooldownMs) waitMs = Math.max(waitMs, cfg.heavyCooldownMs - (now - u.heavyAt));

  if (waitMs > 0) {
    const notify = now - u.warnedAt > 30000;
    if (notify) u.warnedAt = now;
    return { ok: false, notify, waitS: Math.ceil(waitMs / 1000) };
  }
  u.times.push(now);
  if (heavy) u.heavyAt = now;
  return { ok: true };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, u] of users) if (now - Math.max(u.heavyAt, u.times[u.times.length - 1] || 0) > 10 * 60000) users.delete(k);
}, 10 * 60000).unref();

let failures = 0;
const reconnectDelay = () => Math.min(60000, 3000 * 2 ** Math.min(failures++, 5)) + between(0, 2000);
const connected = () => {
  failures = 0;
};

module.exports = { cfg, enqueue, guardSocket, pause, isStale, readLater, checkCommand, reconnectDelay, connected };
