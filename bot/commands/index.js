// All commands in one table: name -> handler(msg, args). Each file in this folder holds one topic.
const handlers = {
  ...require('./general'),
  ...require('./browse'),
  ...require('./read'),
  ...require('./favorites'),
  ...require('./mal'),
  ...require('./watch'),
  ...require('./download'),
  ...require('./sticker'),
  ...require('./sauce'),
  ...require('./adult'),
  ...require('./owner'),
};

const ALIASES = {
  manga: 'm', menu: 'mn', help: 'mn', info: 'i', random: 'r', chapters: 'c', pdf: 'p', pdfall: 'pa', all: 'pa',
  rule34: 'r34', link: 'dlink', getlink: 'dlink', fav: 'f', adult: 'a', whoami: 'w', stats: 's', broadcast: 'bc',
  ban: 'b', unban: 'ub', banlist: 'bl', mode: 'md', sticker: 'st', stiker: 'st', soundsticker: 'sts', audiosticker: 'sts', toimage: 'toimg', img: 'toimg',
  wait: 'sauce', whatanime: 'sauce', trace: 'sauce', source: 'sauce', reverse: 'sauce', download: 'dl', video: 'dl', audio: 'mp3',
  anime: 'an', malmanga: 'mg', ranking: 'top', watch: 'wl', watchlist: 'wl', status: 'up', uptime: 'up',
};

const commands = { ...handlers };
for (const [alias, name] of Object.entries(ALIASES)) commands[alias] = handlers[name];

module.exports = commands;
