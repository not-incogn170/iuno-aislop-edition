// Text to "brat" style picture: black, squeezed, slightly blurry text on white.
const path = require('path');
const { loadPackage, installPackage, memo, notReady } = require('./deps');

const MAX_CHARS = 200;
const SIZE = 512;
const PAD = 28;
const SQUEEZE = 0.85;
const LINE_HEIGHT = 1.08;
// one file per alphabet, as the font package ships them
const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'greek', 'vietnamese'];

// The font package has only font files, so it can't be require()d like other packages.
async function fontDir() {
  const find = () => path.join(path.dirname(require.resolve('@fontsource/arimo/package.json')), 'files');
  try {
    return find();
  } catch {
    await installPackage('@fontsource/arimo').catch(() => {});
  }
  try {
    return find();
  } catch {
    throw notReady('@fontsource/arimo is not available');
  }
}

const load = memo(async () => {
  const canvas = await loadPackage('@napi-rs/canvas');
  const files = await fontDir();
  const families = SUBSETS.map((subset) => {
    const family = `brat-${subset}`;
    canvas.GlobalFonts.registerFromPath(path.join(files, `arimo-${subset}-400-normal.woff2`), family);
    return `"${family}"`;
  });
  return { createCanvas: canvas.createCanvas, font: (px) => `${px}px ${families.join(', ')}, sans-serif` };
});

// Splits one paragraph into lines no wider than max. Returns null if a single word is too wide.
function wrap(ctx, paragraph, max, breakWords) {
  const lines = [];
  let line = [];
  const fits = (words) => ctx.measureText(words.join(' ')).width <= max;
  for (let word of paragraph.split(/\s+/).filter(Boolean)) {
    if (line.length && !fits([...line, word])) {
      lines.push(line);
      line = [];
    }
    while (!fits([word])) {
      if (!breakWords) return null;
      const chars = Array.from(word);
      let n = chars.length - 1;
      while (n > 1 && !fits([chars.slice(0, n).join('')])) n--;
      lines.push([chars.slice(0, n).join('')]);
      word = chars.slice(n).join('');
    }
    line.push(word);
  }
  if (line.length) lines.push(line);
  return lines;
}

// The largest font size at which the whole text fits the square.
function layout(ctx, font, text, width, height) {
  const MIN = 16;
  // a very long word is cut onto more lines rather than printed tiny
  const BREAK_BELOW = 72;
  for (let px = 150; px >= MIN; px -= 2) {
    ctx.font = font(px);
    const parts = text.split('\n').map((p) => wrap(ctx, p, width, px <= BREAK_BELOW));
    if (parts.includes(null)) continue;
    const lines = parts.flat();
    if (lines.length * px * LINE_HEIGHT <= height || px === MIN) return { px, lines };
  }
}

async function renderBrat(text) {
  const { createCanvas, font } = await load();
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SIZE, SIZE);

  const width = (SIZE - PAD * 2) / SQUEEZE;
  const { px, lines } = layout(ctx, font, text.toLowerCase(), width, SIZE - PAD * 2);
  const step = px * LINE_HEIGHT;
  const top = (SIZE - lines.length * step) / 2;

  ctx.translate(PAD, 0);
  ctx.scale(SQUEEZE, 1);
  ctx.font = font(px);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  ctx.filter = 'blur(1.5px)';
  lines.forEach((words, i) => {
    const y = top + step * (i + 0.5);
    // justified: the words of a line are spread over the full width
    const used = words.reduce((sum, w) => sum + ctx.measureText(w).width, 0);
    const gap = words.length > 1 ? (width - used) / (words.length - 1) : 0;
    let x = 0;
    for (const word of words) {
      ctx.fillText(word, x, y);
      x += ctx.measureText(word).width + gap;
    }
  });
  return canvas.toBuffer('image/png');
}

module.exports = { renderBrat, MAX_CHARS };
