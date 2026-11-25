// Parser tests against saved HTML. Need cheerio (npm install); skipped without it.
// When a site changes its markup, save a real page over the fixture and fix the selectors in lib/sources/*.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let cheerioOk = true;
try { require('cheerio'); } catch { cheerioOk = false; }
const opts = { skip: cheerioOk ? false : 'cheerio not installed' };
const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('komiku: search', opts, () => {
  const k = require('../lib/sources/komiku');
  assert.deepStrictEqual(k.parseSearch(fx('komiku-search.html')), [
    { id: 'one-piece', title: 'One Piece' },
    { id: 'one-punch-man', title: 'One Punch Man' },
  ]);
});

test('komiku: detail and chapters (oldest first)', opts, () => {
  const k = require('../lib/sources/komiku');
  const { manga, chapters } = k.parseDetail(fx('komiku-detail.html'), 'one-piece');
  assert.strictEqual(manga.title, 'One Piece');
  assert.strictEqual(manga.status, 'ongoing');
  assert.deepStrictEqual(manga.tags, ['Action', 'Adventure']);
  assert.strictEqual(manga.contentRating, 'safe');
  assert.deepStrictEqual(manga.authors, ['Eiichiro Oda']);
  assert.deepStrictEqual(chapters.map((c) => c.chapter), ['1', '2.5', '1100']);
  assert.strictEqual(chapters[0].id, 'one-piece-chapter-1+one-piece');
});

test('komiku: reader images', opts, () => {
  const k = require('../lib/sources/komiku');
  assert.deepStrictEqual(k.parseReader(fx('komiku-reader.html')), ['https://img.komiku.org/1.jpg', 'https://img.komiku.org/2.webp']);
});
