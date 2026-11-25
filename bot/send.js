// Sending messages: text, media and tap buttons.
const state = require('./state');
const antiban = require('../lib/antiban');
const log = require('../lib/log')('send');
const { t } = require('./text');

// Media to send: { mimetype, data (base64), filename }
class MessageMedia {
  constructor(mimetype, data, filename) {
    this.mimetype = mimetype;
    this.data = data;
    this.filename = filename;
  }
}

// opts: { caption, asSticker, sendMediaAsDocument }. `quoted` is the message to reply to.
async function send(jid, content, opts = {}, quoted) {
  const { sock } = state;
  const options = quoted ? { quoted } : {};
  if (typeof content === 'string') return sock.sendMessage(jid, { text: content }, options);

  const buf = Buffer.from(content.data, 'base64');
  if (opts.asSticker) return sock.sendMessage(jid, { sticker: buf }, options);
  if (!opts.sendMediaAsDocument) {
    const kind = content.mimetype.split('/')[0];
    if (kind === 'image') return sock.sendMessage(jid, { image: buf, caption: opts.caption }, options);
    if (kind === 'video') return sock.sendMessage(jid, { video: buf, mimetype: content.mimetype, caption: opts.caption }, options);
    if (kind === 'audio') return sock.sendMessage(jid, { audio: buf, mimetype: content.mimetype }, options);
  }
  return sock.sendMessage(jid, { document: buf, mimetype: content.mimetype, fileName: content.filename || 'file', caption: opts.caption }, options);
}

// Sends `text` with up to 5 buttons ({ label, value, run? }). `footer` replaces the default footer text.
// A button copies `value`; with run: true, tapping it sends `value` back as a command.
// These are WhatsApp's unofficial "cta_copy" and "quick_reply" buttons. Some clients don't show them,
// so the text should also hold the IDs. If the buttons fail, plain text is sent instead.
async function sendButtons(jid, text, items, quoted, footer) {
  const { sock, baileys } = state;
  if (!baileys?.generateWAMessageFromContent || !items.length) return send(jid, text, {}, quoted);

  try {
    const { generateWAMessageFromContent, proto } = baileys;
    const buttons = items.slice(0, 5).map((i) =>
      i.run
        ? { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: i.label, id: i.value }) }
        : { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: i.label, id: i.value, copy_code: i.value }) }
    );
    const content = generateWAMessageFromContent(
      jid,
      {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: proto.Message.InteractiveMessage.create({
              body: proto.Message.InteractiveMessage.Body.create({ text }),
              footer: proto.Message.InteractiveMessage.Footer.create({ text: footer || t('btn_footer') }),
              nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({ buttons }),
            }),
          },
        },
      },
      quoted ? { quoted } : {}
    );
    const nativeFlowNode = {
      tag: 'biz',
      attrs: {},
      content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }],
    };
    await antiban.enqueue(sock, jid, { text }, () =>
      sock.relayMessage(jid, content.message, { messageId: content.key.id, additionalNodes: [nativeFlowNode] })
    );
  } catch (e) {
    log.error('Buttons failed, sending plain text instead:', e.message);
    await send(jid, text, {}, quoted);
  }
}

// Sends a sticker that plays a sound: a StickerMessage that carries an AudioMessage (WhatsApp's "audio sticker").
// pack: { sticker (WebP), audio (OGG/Opus), seconds, audioMime } from lib/sticker.makeAudioSticker.
// Baileys has no helper for this, so the two media are uploaded and joined by hand, then relayed.
// Older WhatsApp apps show it as a plain sticker.
async function sendAudioSticker(jid, pack, quoted) {
  const { sock, baileys } = state;
  const { prepareWAMessageMedia, generateWAMessageFromContent } = baileys || {};
  if (!prepareWAMessageMedia || !generateWAMessageFromContent) throw new Error('this Baileys version cannot build audio stickers');

  const upload = { upload: sock.waUploadToServer };
  const stickerMedia = await prepareWAMessageMedia({ sticker: pack.sticker }, upload);
  const audioMedia = await prepareWAMessageMedia({ audio: pack.audio, mimetype: pack.audioMime }, upload);
  const content = {
    stickerMessage: {
      ...stickerMedia.stickerMessage,
      audioMessage: { ...audioMedia.audioMessage, seconds: Math.round(pack.seconds) || undefined, ptt: false },
    },
  };
  const msg = generateWAMessageFromContent(jid, content, { userJid: sock.user.id, ...(quoted ? { quoted } : {}) });
  return antiban.enqueue(sock, jid, { sticker: pack.sticker }, () => sock.relayMessage(jid, msg.message, { messageId: msg.key.id }));
}

module.exports = { MessageMedia, send, sendButtons, sendAudioSticker };
