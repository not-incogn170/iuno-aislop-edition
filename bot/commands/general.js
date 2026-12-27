const { t, renderMenuParts } = require('../text');
const { db } = require('../db');
const { MAX_PDF_PAGES, PREFIX } = require('../config');
const { formatDuration, getServerInfo } = require('../../lib/sysinfo');

function menuVars(msg) {
  const now = new Date();
  return {
    name: msg.name || 'there',
    role: msg.isOwner ? 'Owner' : 'User',
    mode: db.settings.public ? 'public' : 'private',
    date: now.toLocaleDateString(),
    time: now.toLocaleTimeString(),
    uptime: formatDuration(process.uptime()),
    max_pdf: MAX_PDF_PAGES,
  };
}

// Only the manga section has buttons; the other menu pages are plain text.
function menuButtons(menu, node) {
  if (!node || (node.key !== 'manga' && node.parent !== 'manga')) return [];
  const open = (label, key) => ({ label, value: key ? `${PREFIX}mn ${key}` : `${PREFIX}mn`, run: true });
  return [
    ...menu.nodes.filter((n) => n.parent === node.key).map((n) => open(n.label, n.key)),
    open(t('btn_menu_back'), node.parent),
  ];
}

module.exports = {
  async mn(msg, args) {
    const menu = renderMenuParts(menuVars(msg), msg.isOwner);
    if (!menu) return msg.reply(t('menu_missing'));
    const key = (args[0] || '').toLowerCase();
    const node = menu.nodes.find((n) => n.key === key);
    const text = node ? node.text : menu.main;
    const buttons = menuButtons(menu, node);
    if (!buttons.length) return msg.reply(text);
    await msg.replyWithButtons(text, buttons, t('btn_footer_menu'));
  },

  async up(msg) {
    await msg.reply(t('status', getServerInfo()));
  },

  async w(msg) {
    await msg.reply(t('whoami', { sender: msg.sender, chat: msg.from, owner: msg.isOwner ? 'yes' : 'no' }));
  },
};
