// MyAnimeList database and news: /an anime info, /mg manga info, /top charts, /season, /schedule, /news
const mal = require('../../lib/mal');
const log = require('../../lib/log')('mal');
const { t } = require('../text');
const { MessageMedia } = require('../send');
const { guard } = require('../malguard');

const KINDS = ['anime', 'manga'];
const tooShort = (q) => !/^\d+$/.test(q) && q.length < 3; // MAL search needs 3+ characters

// Sends an entry as a cover image with the details as caption (text alone if the image fails)
async function sendEntry(msg, entry) {
  const key = entry.kind === 'anime' ? 'anime_details' : 'mal_manga_details';
  const caption = t(key, { ...entry, synopsis: entry.synopsis.slice(0, 500) || '-' });
  if (entry.image) {
    try {
      const { buf, mime } = await mal.downloadImage(entry.image);
      return await msg.reply(new MessageMedia(mime, buf.toString('base64')), { caption });
    } catch {} // no image: send the text alone
  }
  await msg.reply(caption);
}

const info = (kind) => guard(async (msg, args) => {
  const query = args.join(' ').trim();
  if (!query) return msg.reply(t(kind === 'anime' ? 'usage_anime' : 'usage_manga_mal'));
  if (tooShort(query)) return msg.reply(t('mal_query_short'));
  const entry = await mal.find(kind, query);
  if (!entry) return msg.reply(t('no_results'));
  await sendEntry(msg, entry);

  // other matches, so a wrong first guess is easy to fix
  if (!/^\d+$/.test(query)) {
    const others = (await mal.search(kind, query, 5)).filter((e) => e.id !== entry.id).slice(0, 4);
    if (others.length) {
      const list = others.map((e) => t('mal_other_item', { title: e.title, score: e.score, id: e.id, cmd: kind === 'anime' ? 'an' : 'mg' })).join('\n');
      await msg.reply(t('mal_others', { list }));
    }
  }
});

const rankLine = (e, i, extra) => t('mal_list_item', { n: i + 1, title: e.title, score: e.score, id: e.id, extra });

module.exports = {
  an: info('anime'),
  mg: info('manga'),

  // /top anime|manga [filter]
  top: guard(async (msg, args) => {
    const kind = (args[0] || '').toLowerCase();
    const filter = (args[1] || '').toLowerCase();
    if (!KINDS.includes(kind) || (filter && !mal.FILTERS[kind][filter])) return msg.reply(t('usage_top'));
    const items = await mal.getTop(kind, filter, 10);
    if (!items.length) return msg.reply(t('no_results'));
    const list = items
      .map((e, i) => rankLine(e, i, kind === 'anime' ? `${e.type}, ${e.episodes} eps, ${e.status}` : `${e.type}, ${e.chapters} ch, ${e.status}`))
      .join('\n');
    await msg.reply(t('mal_list', { title: t('mal_top_title', { kind, filter: filter || 'score' }), list, cmd: kind === 'anime' ? 'an' : 'mg' }));
  }),

  // /season [now|upcoming]
  season: guard(async (msg, args) => {
    const which = (args[0] || 'now').toLowerCase();
    if (!['now', 'upcoming'].includes(which)) return msg.reply(t('usage_season'));
    const items = await mal.getSeason(which, 10);
    if (!items.length) return msg.reply(t('no_results'));
    const list = items.map((e, i) => rankLine(e, i, `${e.type}, ${e.episodes} eps`)).join('\n');
    await msg.reply(t('mal_list', { title: t(`mal_season_${which}`), list, cmd: 'an' }));
  }),

  // /schedule [monday..sunday|today]
  schedule: guard(async (msg, args) => {
    let day = (args[0] || 'today').toLowerCase();
    if (day === 'today') day = mal.jstNow().day;
    if (!mal.DAYS.includes(day)) return msg.reply(t('usage_schedule'));
    const items = await mal.getSchedule(day, 12);
    if (!items.length) return msg.reply(t('no_results'));
    const list = items.map((e, i) => rankLine(e, i, e.broadcast)).join('\n');
    await msg.reply(t('mal_list', { title: t('mal_schedule_title', { day }), list, cmd: 'an' }));
  }),

  // /news [keyword]: latest MyAnimeList news, optionally only items that mention the keyword
  // (the RSS feed needs no Client ID, so this one is not guarded)
  news: async (msg, args) => {
    const keyword = args.join(' ').trim();
    let articles;
    try {
      articles = await mal.getNews(keyword, 5);
    } catch (err) {
      log.error('news feed failed:', err.message);
      return msg.reply(t('news_unavailable'));
    }
    if (!articles.length) return msg.reply(t(keyword ? 'news_none' : 'news_unavailable', { keyword }));
    const list = articles.map((a) => t('news_item', { ...a, excerpt: a.excerpt.slice(0, 140) })).join('\n\n');
    await msg.reply(t('news_result', { heading: keyword ? t('news_heading_keyword', { keyword }) : t('news_heading'), list }));
  },
};
