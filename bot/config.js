// Settings from .env and the bot's fixed limits.
const log = require('../lib/log')('config');

// OWNER_NUMBER: one or more numbers (country code, no "+"), comma-separated. A WhatsApp ID/LID is also accepted.
const OWNER_NUMBERS = (process.env.OWNER_NUMBER || '')
  .split(',')
  .map((x) => x.replace(/\D/g, ''))
  .filter(Boolean);
if (!OWNER_NUMBERS.length) log.warn('OWNER_NUMBER is not set in .env, so there is no owner.');

module.exports = {
  PREFIX: '/',
  AUTH_DIR: './auth',
  DB_FILE: './data.json',
  PAIRING_PHONE: (process.env.BOT_NUMBER || process.env.PAIRING_PHONE || '').replace(/\D/g, ''),
  OWNER_NUMBERS,

  // Adult mode does nothing unless ALLOW_ADULT=true. Groups also need ALLOW_ADULT_GROUPS=true.
  ALLOW_ADULT: process.env.ALLOW_ADULT === 'true',
  ALLOW_ADULT_GROUPS: process.env.ALLOW_ADULT_GROUPS === 'true',

  MAX_PDF_PAGES: 80, // pages per chapter PDF
  BATCH_SIZE: 5, // chapters per /pa call
  R34_RESULTS: 3, // posts per /r34
  UPDATE_CHECK_INTERVAL_MS: 30 * 60 * 1000, // new-chapter check for favorites
  WATCH_CHECK_INTERVAL_MS: 60 * 60 * 1000, // new-episode / news check for the MAL watchlist
  MAX_WATCHED: 15, // titles per user
};
