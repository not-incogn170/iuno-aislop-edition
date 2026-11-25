// Offline tests for the source layer: ids, dispatch, content rules. No network and no cheerio needed.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

// Dependencies that may not be installed yet (npm install) are replaced by an inert stub: these tests never call them.
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  try {
    return realResolve.call(this, req, ...rest);
  } catch (e) {
    if (['cheerio', 'axios', 'pdfkit'].includes(req)) return require.resolve('./stub-deps.js');
    throw e;
  }
};

const common = require('../lib/sources/common');
const sources = require('../lib/sources');
const { SAFE_RATINGS } = require('../lib/mangadex');

test('classifyGenres: adult, suggestive, blocked', () => {
  assert.deepStrictEqual(common.classifyGenres(['Action', 'Comedy']), { contentRating: 'safe', blocked: false });
  assert.strictEqual(common.classifyGenres(['Ecchi']).contentRating, 'suggestive');
  assert.strictEqual(common.classifyGenres(['Mature']).contentRating, 'suggestive');
  assert.strictEqual(common.classifyGenres(['Hentai']).contentRating, 'pornographic');
  assert.strictEqual(common.classifyGenres(['smut']).contentRating, 'pornographic');
  assert.strictEqual(common.classifyGenres(['Shotacon']).blocked, true);
  assert.strictEqual(common.classifyGenres(['Shounen']).blocked, false); // not "shota"
});

test('chapter ids carry their manga', () => {
  const id = common.joinChapterId('one-piece-chapter-1', 'one-piece');
  assert.deepStrictEqual(common.splitChapterId(id), { chapterId: 'one-piece-chapter-1', mangaId: 'one-piece' });
  assert.throws(() => common.splitChapterId('nope'));
  assert.throws(() => common.splitChapterId('+x'));
});

test('chapterNumber', () => {
  assert.strictEqual(common.chapterNumber('Chapter 12.5'), '12.5');
  assert.strictEqual(common.chapterNumber('Ch.7 - Title'), '7');
  assert.strictEqual(common.chapterNumber('Oneshot'), null);
});

test('resolve picks the source by id prefix', () => {
  assert.strictEqual(sources.resolve('a1c7c817-4e59-43b7-9365-09675a149a6f').source.key, 'mangadex');
  assert.deepStrictEqual([sources.resolve('kk:one-piece').source.key, sources.resolve('kk:one-piece').raw], ['komiku', 'one-piece']);
  assert.throws(() => sources.resolve('kk:'));
});

test('parseSearchArgs', () => {
  assert.deepStrictEqual(
    [sources.parseSearchArgs(['komiku', 'one', 'piece']).source.key, sources.parseSearchArgs(['komiku', 'one', 'piece']).query],
    ['komiku', 'one piece']
  );
  assert.strictEqual(sources.parseSearchArgs(['kk', 'berserk']).source.key, 'komiku');
  // a lone source name is a title, not a source
  assert.deepStrictEqual([sources.parseSearchArgs(['komiku']).source.key, sources.parseSearchArgs(['komiku']).query], ['mangadex', 'komiku']);
  assert.strictEqual(sources.parseSearchArgs(['naruto']).query, 'naruto');
});

test('search on scraped sources drops disallowed and blocked titles, prefixes ids', async () => {
  const komiku = sources.sourceByName('kk');
  const orig = { search: komiku.search, getManga: komiku.getManga };
  const { fail } = require('../lib/errors');
  komiku.search = async () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  komiku.getManga = async (id, ratings) => {
    if (id === 'b') throw fail('blocked');
    if (id === 'c') return { id, title: 'C', contentRating: 'pornographic', authors: [], tags: [] };
    return { id, title: 'A', contentRating: 'safe', authors: [], tags: [] };
  };
  // sources enforce the rating inside getManga; emulate that for 'c'
  const real = komiku.getManga;
  komiku.getManga = async (id, ratings) => {
    const m = await real(id, ratings);
    if (!ratings.includes(m.contentRating)) throw fail('blocked');
    return m;
  };
  try {
    const out = await sources.search(komiku, 'x', SAFE_RATINGS);
    assert.deepStrictEqual(out.map((m) => m.id), ['kk:a']);
    // all failing for a real error surfaces that error
    komiku.getManga = async () => { throw fail('sourceDown'); };
    await assert.rejects(sources.search(komiku, 'x', SAFE_RATINGS), (e) => e.sourceDown);
  } finally {
    Object.assign(komiku, orig);
  }
});

test('button regex accepts prefixed ids and still rejects other commands', () => {
  const src = require('fs').readFileSync(require.resolve('../bot/buttons.js'), 'utf8');
  const re = new RegExp(src.match(/ALLOWED_COMMAND_RE = (\/.*\/);/)[1].slice(1, -1));
  assert.ok(re.test('/pa kk:one-piece en 2'));
  assert.ok(re.test('/pa kk:one-piece-v2.5 en 1'));
  assert.ok(re.test('/pa a1c7c817-4e59-43b7-9365-09675a149a6f en 3'));
  assert.ok(re.test('/mn find'));
  assert.ok(!re.test('/dl http://x'));
  assert.ok(!re.test('/pa kk:a;rm en 1'));
});

test('fileTag is file-name safe', () => {
  assert.match(sources.fileTag('kk:chap ter/../x+y'), /^[\w.-]+$/);
});
