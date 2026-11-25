// The WhatsApp connection: log in (QR code or pairing code), reconnect when it drops, pass messages on.
const qrcode = require('qrcode-terminal');
const silentLogger = require('../lib/silentLogger');
const antiban = require('../lib/antiban');
const log = require('../lib/log')('connection');
const state = require('./state');
const { AUTH_DIR, PAIRING_PHONE } = require('./config');
const { handleMessage } = require('./handler');
const { startUpdates, stopUpdates } = require('./updates');

// Baileys may be CJS or ESM depending on the version; a dynamic import handles both
async function loadBaileys() {
  const mod = await import('@lyncxteams/baileys');
  const lib = mod.useMultiFileAuthState ? mod : mod.default;
  const makeWASocket = [mod.makeWASocket, mod.default?.default, mod.default].find((f) => typeof f === 'function');
  return { lib, makeWASocket };
}

async function showLogin(sock, qr, pairing) {
  if (!PAIRING_PHONE || sock.authState.creds.registered) return qrcode.generate(qr, { small: true });
  if (pairing.requested) return;

  pairing.requested = true;
  try {
    const code = await sock.requestPairingCode(PAIRING_PHONE);
    log.info(`Pairing code: ${code}\nWhatsApp > Linked devices > Link with phone number instead`);
  } catch (e) {
    pairing.requested = false;
    log.error('Pairing code request failed:', e.message);
  }
}

function handleClose(lastDisconnect, DisconnectReason, reconnect) {
  stopUpdates();
  const code = lastDisconnect?.error?.output?.statusCode;
  log.warn(`Connection closed (code ${code ?? 'unknown'})`);

  if (code === DisconnectReason.loggedOut) {
    log.info(`Logged out. Delete the ${AUTH_DIR} folder and restart to log in again.`);
  } else if (code === DisconnectReason.connectionReplaced) {
    // Reconnecting would start a tug-of-war with the other session, which WhatsApp treats as abuse
    log.info('Connection replaced: this number is open somewhere else. Stop the other session, then restart the bot.');
  } else {
    const wait = code === DisconnectReason.restartRequired ? 1000 : antiban.reconnectDelay();
    log.info(`Reconnecting in ${Math.round(wait / 1000)}s...`);
    setTimeout(reconnect, wait);
  }
}

async function startSock() {
  const { lib, makeWASocket } = await loadBaileys();
  const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = lib;
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth,
    logger: silentLogger,
    browser: ['Iuno Scraper', 'Chrome', '1.0.0'],
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });
  antiban.guardSocket(sock); // all sends go through the anti-spam queue
  state.sock = sock;
  state.baileys = lib;

  sock.ev.on('creds.update', saveCreds);

  const pairing = { requested: false };
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) await showLogin(sock, qr, pairing);
    if (connection === 'open') {
      log.info('Bot is ready.');
      antiban.connected();
      startUpdates();
    }
    if (connection === 'close') handleClose(lastDisconnect, DisconnectReason, startSock);
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      if (!m.message || m.key.remoteJid === 'status@broadcast') continue;
      if (antiban.isStale(m)) continue; // backlog from while the bot was offline
      if (!m.key.fromMe) antiban.readLater(sock, m.key);
      handleMessage(m).catch((e) => log.error('message handler crashed:', e.stack || e.message));
    }
  });
}

module.exports = { startSock };
