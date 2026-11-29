require('dotenv').config();
const log = require('./lib/log')('main');
const { loadBlockedTags } = require('./lib/mangadex');
const sticker = require('./lib/sticker');
const downloader = require('./lib/downloader');
const { startSock } = require('./bot/connection');

process.on('unhandledRejection', (reason) => log.error('Unhandled rejection:', reason?.stack || reason));
process.on('uncaughtException', (err) => log.error('Uncaught exception:', err.stack || err));

sticker.prepare().catch((e) => log.error('Sticker maker not ready:', e.message));
downloader.prepare();

loadBlockedTags().finally(() => startSock().catch((e) => log.error('Failed to start:', e.stack || e.message)));
