// Downloads the media of a message found with findStickerSource().
const silentLogger = require('../lib/silentLogger');
const state = require('./state');

const downloadMedia = (source) =>
  state.baileys.downloadMediaMessage(source.message, 'buffer', {}, {
    logger: silentLogger,
    reuploadRequest: state.sock.updateMediaMessage,
  });

module.exports = { downloadMedia };
