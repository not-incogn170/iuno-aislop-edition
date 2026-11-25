// Reading chapters as PDF: /p one chapter, /pa all chapters in batches. Works for every source (see lib/sources).
const sources = require('../../lib/sources');
const { buildPdf } = require('../../lib/pdf');
const log = require('../../lib/log')('read');
const { sleep } = require('../../lib/util');
const { t } = require('../text');
const { PREFIX, MAX_PDF_PAGES, BATCH_SIZE } = require('../config');
const { ratingsFor } = require('../access');
const { chapterVars } = require('../format');
const { MessageMedia } = require('../send');

const pdfMedia = (pdf, filename) => new MessageMedia('application/pdf', pdf.toString('base64'), filename);
const asDocument = { sendMediaAsDocument: true };

const batchesRunning = new Set(); // chats with a /pa batch in progress

// Sends one chapter of a batch. A chapter that is too long or fails is skipped with a note.
async function sendBatchChapter(msg, chapter) {
  const vars = chapterVars(chapter);
  try {
    const { urls, headers } = await sources.getChapterPages(chapter.id);
    if (urls.length > MAX_PDF_PAGES) {
      return await msg.reply(t('batch_skip_long', { chapter: vars.chapter, total: urls.length, max: MAX_PDF_PAGES }));
    }
    const pdf = await buildPdf(urls, headers);
    const name = `chapter-${String(vars.chapter).replace(/[^\w.-]+/g, '_')}-${sources.fileTag(chapter.id).slice(-12)}.pdf`;
    await msg.reply(pdfMedia(pdf, name), asDocument);
  } catch (e) {
    log.error(`chapter ${vars.chapter} (${chapter.id}) failed:`, e.message);
    await msg.reply(t('batch_chapter_fail', { chapter: vars.chapter }));
  }
}

async function sendBatch(msg, mangaId, lang, batch) {
  const ratings = ratingsFor(msg);
  await sources.getManga(mangaId, ratings); // refuses disallowed ratings and tags
  const all = await sources.getAllChapters(mangaId, lang, ratings);
  if (!all.length) return msg.reply(t('no_chapters'));

  const batches = Math.ceil(all.length / BATCH_SIZE);
  if (batch > batches) return msg.reply(t('batch_out_of_range', { batch, batches }));

  const slice = all.slice((batch - 1) * BATCH_SIZE, batch * BATCH_SIZE);
  await msg.reply(t('batch_start', { batch, batches, count: slice.length, total: all.length }));
  for (const chapter of slice) {
    await sendBatchChapter(msg, chapter);
    await sleep(1500); // be gentle with the manga site and WhatsApp
  }

  if (batch >= batches) return msg.reply(t('batch_done_all', { batches }));
  const nextCount = Math.min(BATCH_SIZE, all.length - batch * BATCH_SIZE);
  await msg.replyWithButtons(t('batch_done_more', { batch, batches, id: mangaId, lang, next: batch + 1 }), [
    { label: t('btn_batch_next', { count: nextCount }), value: `${PREFIX}pa ${mangaId} ${lang} ${batch + 1}`, run: true },
  ]);
}

module.exports = {
  // /p <chapterId>
  async p(msg, args) {
    if (!args[0]) return msg.reply(t('usage_pdf'));
    await sources.assertChapterAllowed(args[0], ratingsFor(msg));
    const { urls, headers } = await sources.getChapterPages(args[0]);
    if (urls.length > MAX_PDF_PAGES) return msg.reply(t('pdf_too_long', { total: urls.length, max: MAX_PDF_PAGES }));
    await msg.reply(t('pdf_building', { total: urls.length }));
    await msg.reply(pdfMedia(await buildPdf(urls, headers), `chapter-${sources.fileTag(args[0]).slice(0, 24)}.pdf`), asDocument);
  },

  // /pa <mangaId> [lang] [batch]: all chapters, BATCH_SIZE at a time
  async pa(msg, args) {
    if (!args[0]) return msg.reply(t('usage_pdf_all', { size: BATCH_SIZE }));
    if (batchesRunning.has(msg.from)) return msg.reply(t('batch_busy'));

    batchesRunning.add(msg.from);
    try {
      await sendBatch(msg, args[0], args[1] || 'en', Math.max(parseInt(args[2], 10) || 1, 1));
    } finally {
      batchesRunning.delete(msg.from);
    }
  },
};
