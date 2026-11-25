// Wraps a MyAnimeList command: replies nicely when MAL_CLIENT_ID is missing or MAL rejects it.
const mal = require('../lib/mal');
const { t } = require('./text');

const guard = (fn) => async (msg, args) => {
  if (!mal.isConfigured()) return msg.reply(t('mal_not_configured'));
  try {
    return await fn(msg, args);
  } catch (err) {
    if (err.badClientId) return msg.reply(t('mal_bad_key'));
    throw err;
  }
};

module.exports = { guard };
