// Reads button taps. A tapped button comes back as a response message that holds the button's id,
// and WhatsApp uses a different shape depending on the client, so all of them are checked.
// Only the batch download command and the menu (categories and pages) are accepted, so a forged response can't run anything else.
const { PREFIX } = require('./config');
const log = require('../lib/log')('buttons');

const ALLOWED_COMMAND_RE = /^\/(?:pa [\w.:-]{1,80} [\w-]{1,10} \d{1,4}|mn(?: [a-z0-9]{1,12}(?: \d{1,2})?)?)$/;

function buttonIdOf(msg) {
  const native = msg.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (native) {
    try {
      return String(JSON.parse(native).id || '');
    } catch {
      return '';
    }
  }
  return String(
    msg.buttonsResponseMessage?.selectedButtonId ||
      msg.templateButtonReplyMessage?.selectedId ||
      msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
      ''
  );
}

// The command a tapped button stands for (e.g. "/pa <id> en 2"), or '' if `msg` isn't a button tap
function commandFromButton(msg) {
  if (!msg) return '';
  const id = buttonIdOf(msg).trim();
  if (!id) {
    if (msg.interactiveResponseMessage) log.warn('Unrecognized button response:', JSON.stringify(msg.interactiveResponseMessage).slice(0, 300));
    return '';
  }
  if (!id.startsWith(PREFIX) || !ALLOWED_COMMAND_RE.test(id.replace(PREFIX, '/'))) {
    log.warn('Ignored button id:', id.slice(0, 80));
    return '';
  }
  log.debug('Button tapped:', id);
  return id;
}

module.exports = { commandFromButton };
