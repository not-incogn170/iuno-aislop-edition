const test = require('node:test');
const assert = require('node:assert');
const { renderBrat } = require('../lib/brat');

const installed = () => {
  try {
    require.resolve('@napi-rs/canvas');
    require.resolve('@fontsource/arimo/package.json');
    return true;
  } catch {
    return false;
  }
};

test('renderBrat: short, long and unbroken text all become a PNG', async (t) => {
  if (!installed()) return t.skip('canvas or font package is not installed');
  for (const text of ['halo', 'a'.repeat(200), 'baris satu\nbaris dua '.repeat(9)]) {
    const png = await renderBrat(text);
    assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');
  }
});
