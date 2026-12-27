const state = require('./state');
const antiban = require('../lib/antiban');
const log = require('../lib/log')('send');
const { t } = require('./text');

class MessageMedia {
  constructor(mimetype, data, filename) {
    this.mimetype = mimetype;
    this.data = data;
    this.filename = filename;
  }
}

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

// WhatsApp refuses edits after about 15 minutes
const EDIT_WINDOW_MS = 14 * 60 * 1000;

// The reply methods of one command. After status(), the next text reply replaces
// the status message; media can't, so it is sent and the status changes to "done".
function replier(jid, quoted) {
  let pending = null;

  const take = () => {
    const current = pending;
    pending = null;
    return current && Date.now() - current.at < EDIT_WINDOW_MS ? current : null;
  };
  const edit = (status, text) => state.sock.sendMessage(jid, { text, edit: status.key });
  const thenDone = async (sending) => {
    const result = await sending();
    const status = take();
    if (status) await edit(status, t('done')).catch((e) => log.error('could not edit the status:', e.message));
    return result;
  };

  return {
    async status(text) {
      const sent = await send(jid, text, {}, quoted);
      pending = sent?.key ? { key: sent.key, at: Date.now() } : null;
    },
    reply(content, opts) {
      if (typeof content !== 'string') return thenDone(() => send(jid, content, opts, quoted));
      const status = take();
      return status ? edit(status, content) : send(jid, content, opts, quoted);
    },
    replyWithButtons: (text, items, footer) => thenDone(() => sendButtons(jid, text, items, quoted, footer)),
    replyAudioSticker: (pack) => thenDone(() => sendAudioSticker(jid, pack, quoted)),
  };
}

module.exports = { MessageMedia, send, sendButtons, sendAudioSticker, replier };
