const { commandFromButton } = require('./buttons');

const URL_RE = /https?:\/\/[^\s<>"']+/i;

function unwrap(message) {
  let msg = message;
  for (let i = 0; i < 4 && msg; i++) {
    const inner =
      msg.ephemeralMessage?.message ||
      msg.viewOnceMessage?.message ||
      msg.viewOnceMessageV2?.message ||
      msg.documentWithCaptionMessage?.message;
    if (!inner) break;
    msg = inner;
  }
  return msg;
}

const captionOf = (msg) =>
  msg?.conversation || msg?.extendedTextMessage?.text || msg?.imageMessage?.caption || msg?.videoMessage?.caption || '';

function textOf(m) {
  const msg = unwrap(m.message);
  return commandFromButton(msg) || captionOf(msg) || msg?.documentMessage?.caption || '';
}

// Text of the message being replied to.
function quotedText(raw) {
  const quoted = unwrap(raw.message)?.extendedTextMessage?.contextInfo?.quotedMessage;
  return quoted ? captionOf(unwrap(quoted)) : '';
}

function findUrl(raw, typed) {
  const quoted = unwrap(raw.message)?.extendedTextMessage?.contextInfo?.quotedMessage;
  const text = [typed, quoted && captionOf(unwrap(quoted))].find((s) => s && URL_RE.test(s));
  return text ? text.match(URL_RE)[0].replace(/[).,!?]+$/, '') : null;
}

function mediaIn(message) {
  const msg = unwrap(message);
  if (!msg) return null;
  if (msg.imageMessage) return { type: 'image', node: msg.imageMessage, animated: false };
  if (msg.videoMessage) return { type: 'video', node: msg.videoMessage, animated: true };
  if (msg.stickerMessage) return { type: 'image', node: msg.stickerMessage, animated: !!msg.stickerMessage.isAnimated };
  const mime = msg.documentMessage?.mimetype || '';
  if (mime === 'image/gif' || mime.startsWith('video/')) return { type: 'video', node: msg.documentMessage, animated: true };
  if (mime.startsWith('image/')) return { type: 'image', node: msg.documentMessage, animated: false };
  return null;
}

function findStickerSource(m) {
  const own = mediaIn(m.message);
  if (own) return { ...own, message: m };

  const ctx = unwrap(m.message)?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage && mediaIn(ctx.quotedMessage);
  if (!quoted) return null;
  return {
    ...quoted,
    message: {
      key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, fromMe: false, participant: ctx.participant },
      message: unwrap(ctx.quotedMessage),
    },
  };
}

function findQuotedAudio(m) {
  const ctx = unwrap(m.message)?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage && unwrap(ctx.quotedMessage);
  if (!quoted?.audioMessage) return null;
  return {
    seconds: quoted.audioMessage.seconds || 0,
    message: {
      key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, fromMe: false, participant: ctx.participant },
      message: quoted,
    },
  };
}

function findQuotedSticker(m) {
  const ctx = unwrap(m.message)?.extendedTextMessage?.contextInfo;
  const quoted = ctx?.quotedMessage && unwrap(ctx.quotedMessage);
  if (!quoted?.stickerMessage) return null;
  return {
    animated: !!quoted.stickerMessage.isAnimated,
    message: {
      key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, fromMe: false, participant: ctx.participant },
      message: quoted,
    },
  };
}

module.exports = { unwrap, textOf, quotedText, findUrl, findStickerSource, findQuotedSticker, findQuotedAudio };
