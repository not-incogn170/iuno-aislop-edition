// Loads src/menu.txt and src/reply.txt. Both are re-read when the file changes, so edits apply without a restart.
const fs = require('fs');
const path = require('path');
const log = require('./log')('templates');

const SRC_DIR = path.join(__dirname, '..', 'src');
const cache = {};
const warned = new Set();

function warnOnce(key, text) {
  if (warned.has(key)) return;
  warned.add(key);
  log.error(text);
}

// Reads a file from /src, cached until its modified time changes
function load(file, parse) {
  const p = path.join(SRC_DIR, file);
  try {
    const mtime = fs.statSync(p).mtimeMs;
    if (cache[file]?.mtime !== mtime) {
      const raw = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
      cache[file] = { mtime, value: parse(raw) };
    }
    return cache[file].value;
  } catch (e) {
    warnOnce(`file:${file}`, `Could not read src/${file}: ${e.message}`);
    return null;
  }
}

const stripComments = (raw) =>
  raw.split('\n').filter((l) => !l.startsWith('##')).join('\n');

// reply.txt format: "[key]" on its own line, then the text (any number of lines)
function parseReplies(raw) {
  const map = {};
  let key = null;
  let buf = [];
  const flush = () => {
    if (key) map[key] = buf.join('\n').replace(/^\n+|\n+$/g, '');
  };
  for (const line of stripComments(raw).split('\n')) {
    const m = line.match(/^\[([a-z0-9_]+)\]\s*$/i);
    if (m) {
      flush();
      key = m[1];
      buf = [];
    } else if (key) {
      buf.push(line);
    }
  }
  flush();
  return map;
}

// Replaces {name} with vars.name. Unknown placeholders are left untouched.
const fill = (text, vars) =>
  text.replace(/\{(\w+)\}/g, (whole, k) => (k in vars ? String(vars[k] ?? '') : whole));

const tidy = (text) => text.replace(/[ \t]+$/gm, '').trim();

function t(key, vars = {}) {
  const map = load('reply.txt', parseReplies) || {};
  if (!(key in map)) {
    warnOnce(`key:${key}`, `Missing reply "[${key}]" in src/reply.txt`);
    return `[missing reply: ${key}]`;
  }
  return tidy(fill(map[key], vars));
}

// menu.txt: same {placeholders}; text inside <owner>...</owner> is only shown to owners.
// The text above the first "@@ key | Button label [| parent]" line is the main menu; every "@@" line starts a category.
function parseMenu(raw, isOwner) {
  const withOwner = raw.replace(/<owner>([\s\S]*?)<\/owner>/g, isOwner ? '$1' : '');
  const main = [];
  const nodes = [];
  let current = main;
  for (const line of withOwner.split('\n')) {
    const m = line.match(/^@@\s*([a-z0-9]{1,12})\s*\|\s*([^|]+?)\s*(?:\|\s*([a-z0-9]{1,12})\s*)?$/i);
    if (m) {
      const node = { key: m[1].toLowerCase(), label: m[2], parent: m[3] ? m[3].toLowerCase() : null, lines: [] };
      nodes.push(node);
      current = node.lines;
    } else {
      current.push(line);
    }
  }
  return { main: main.join('\n'), nodes };
}

const tidyMenu = (text, vars) => tidy(fill(text, vars)).replace(/\n{3,}/g, '\n\n');

// The menu as a tree: { main: text, nodes: [{ key, label, parent, text }] }. Owner-only parts are left out for non-owners.
function renderMenuParts(vars, isOwner) {
  const raw = load('menu.txt', stripComments);
  if (raw == null) return null;
  const parts = parseMenu(raw, isOwner);
  return {
    main: tidyMenu(parts.main, vars),
    nodes: parts.nodes.map((n) => ({ key: n.key, label: n.label, parent: n.parent, text: tidyMenu(n.lines.join('\n'), vars) })),
  };
}

module.exports = { t, renderMenuParts };
