// /mn menu, /w sender info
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

const MAX_BUTTONS = 3; // buttons in one menu message, navigation included

// What one menu message shows: its text and up to MAX_BUTTONS buttons.
// Items (categories) first, then a Next button when they don't all fit, then Back.
function menuView(menu, key, page) {
  const node = menu.nodes.find((n) => n.key === key);
  const items = menu.nodes.filter((n) => (node ? n.parent === node.key : !n.parent));
  const text = node ? node.text : menu.main;
  const mnKey = node ? node.key : 'main';

  // Back goes one level up: sub-category -> category -> main menu. The main menu has no Back.
  const back = node ? { label: t('btn_menu_back'), value: node.parent ? `${PREFIX}mn ${node.parent}` : `${PREFIX}mn`, run: true } : null;
  const room = MAX_BUTTONS - (back ? 1 : 0);
  const paged = items.length > room;
  const perPage = paged ? room - 1 : room; // one slot goes to the Next button
  const pages = paged ? Math.ceil(items.length / perPage) : 1;
  const current = Math.min(Math.max(page, 1), pages);

  const buttons = items
    .slice((current - 1) * perPage, current * perPage)
    .map((n) => ({ label: n.label, value: `${PREFIX}mn ${n.key}`, run: true }));
  if (paged) {
    const last = current === pages;
    buttons.push({ label: t(last ? 'btn_menu_first' : 'btn_menu_next'), value: `${PREFIX}mn ${mnKey} ${last ? 1 : current + 1}`, run: true });
  }
  if (back) buttons.push(back);

  return { text: paged ? `${text}\n\n${t('menu_page', { page: current, pages })}` : text, buttons };
}

module.exports = {
  // /mn opens the main menu, /mn <category> opens a category, /mn <category> <page> a later page of it.
  // Each message has at most 3 buttons: categories, a Next button when they don't fit, or Back.
  async mn(msg, args) {
    const menu = renderMenuParts(menuVars(msg), msg.isOwner);
    if (!menu) return msg.reply(t('menu_missing'));
    const view = menuView(menu, (args[0] || '').toLowerCase(), parseInt(args[1], 10) || 1);
    await msg.replyWithButtons(view.text, view.buttons, t('btn_footer_menu'));
  },

  // /up: public status, uptime plus a few server numbers (nothing that identifies the machine)
  async up(msg) {
    await msg.reply(t('status', getServerInfo()));
  },

  async w(msg) {
    await msg.reply(t('whoami', { sender: msg.sender, chat: msg.from, owner: msg.isOwner ? 'yes' : 'no' }));
  },
};
