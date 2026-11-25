// Helpers that build manga replies, shared by several commands. They take the normalized shapes from lib/sources.
const { downloadBuffer } = require('../lib/pdf');
const { t } = require('./text');
const { MessageMedia } = require('./send');

const chapterVars = (c) => ({
  chapter: c.chapter ?? '?',
  title: c.title || '',
  title_suffix: c.title ? ' - ' + c.title : '',
  id: c.id,
});

// Manga details with the cover (when it can be fetched) and a copy-ID button
async function sendMangaDetails(msg, manga, hint = '') {
  const caption = t('manga_details', {
    title: manga.title,
    authors: manga.authors.join(', ') || '?',
    status: manga.status || '?',
    tags: manga.tags.slice(0, 8).join(', '),
    description: manga.description.slice(0, 600),
  });

  let sent = false;
  if (manga.cover) {
    try {
      const { buf, mime } = await downloadBuffer(manga.cover.url, manga.cover.headers);
      await msg.reply(new MessageMedia(mime, buf.toString('base64')), { caption });
      sent = true;
    } catch {} // no cover: send the text alone
  }
  if (!sent) await msg.reply(caption);
  await msg.replyWithButtons(t('manga_id', { id: manga.id, hint }), [{ label: t('btn_copy_manga_id'), value: manga.id }]);
}

module.exports = { chapterVars, sendMangaDetails };
