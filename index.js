// Entry point. Layout:
//   bot/        the WhatsApp bot: connection.js -> handler.js -> commands/*.js (one file per topic)
//   lib/        independent libraries: mangadex, downloader (youtube + ytdlp), rule34, sticker, antiban
//   src/        texts you can edit while the bot runs: menu.txt, reply.txt
// Set DEBUG=true in .env to see every command and its timing in the log.
require('dotenv').config();
const log = require('./lib/log')('main');
const { loadBlockedTags } = require('./lib/mangadex');
const sticker = require('./lib/sticker');
const downloader = require('./lib/downloader');
const { startSock } = require('./bot/connection');

process.on('unhandledRejection', (reason) => log.error('Unhandled rejection:', reason?.stack || reason));
process.on('uncaughtException', (err) => log.error('Uncaught exception:', err.stack || err));

// Warm up what the first user would otherwise wait for. A failure here only disables that feature.
sticker.prepare().catch((e) => log.error('Sticker maker not ready:', e.message));
downloader.prepare();

loadBlockedTags().finally(() => startSock().catch((e) => log.error('Failed to start:', e.stack || e.message)));
