// Offline tests for /r34 tag handling and the request that is sent (HTTP is faked).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

let lastParams = null;
const fakeAxios = { get: async (_url, cfg) => { lastParams = cfg.params; return { data: fakeData }; } };
let fakeData = [];
const realLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'axios' ? fakeAxios : realLoad.call(this, req, ...rest); };
const r34 = require('../lib/rule34');

test('cleanTags: two tags in every separator style', () => {
  assert.deepStrictEqual(r34.cleanTags('tag_one tag_two'), ['tag_one', 'tag_two']);
  assert.deepStrictEqual(r34.cleanTags('tag_one+tag_two'), ['tag_one', 'tag_two']);
  assert.deepStrictEqual(r34.cleanTags('Tag_One, tag_two'), ['tag_one', 'tag_two']);
});

test('cleanTags: operators dropped, minor-related terms blocked', () => {
  assert.deepStrictEqual(r34.cleanTags('a -b rating:safe ~c d'), ['a', 'd']);
  assert.throws(() => r34.cleanTags('a loli'), (e) => e.blocked);
  assert.throws(() => r34.cleanTags('school_girl'), (e) => e.blocked);
});

test('searchRule34 sends only the user tags, and still filters blocked results', async () => {
  process.env.R34_API_KEY = 'k'; process.env.R34_USER_ID = 'u';
  const ok = (id, tags) => ({ id, file_url: `https://api-cdn.rule34.xxx/images/${id}.jpg`, tags, score: 1 });
  fakeData = [ok(1, 'a b original'), ok(2, 'a b young'), ok(3, 'a b teen_titans'), ok(4, 'a b solo')];
  const posts = await r34.searchRule34('a b', 10);
  assert.strictEqual(lastParams.tags, 'a b'); // no "-loli -shota ..." padding
  assert.deepStrictEqual(posts.map((p) => String(p.id)).sort(), ['1', '4']);
});
