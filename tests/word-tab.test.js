// The Arabic word section is the only part of the app that answers "what does this word mean
// and where does it appear", so its wiring is pinned: the tab exists, the router knows it, the
// dictionary and root endpoints are the ones actually used, and the versions move together.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('the tab is in the nav and the router', () => {
  assert.match(html, /data-tab="word"/);
  assert.match(html, /tab === "word"\) renderWord\(view\)/);
  assert.match(html, /const TAB_ORDER = \[[^\]]*"word"/);
});

test('a keyboard shortcut reaches it', () => {
  assert.match(html, /\^\[1-7\]\$/);
  const order = /const TAB_ORDER = \[([^\]]*)\]/.exec(html)[1];
  assert.strictEqual(order.split(',').length, 7);
});

test('?tab=word opens the section from an installed shortcut', () => {
  const allowed = /const allowed = \[([^\]]*)\]/.exec(html)[1];
  assert.match(allowed, /"word"/);
});

test('it uses the dictionary and root endpoints, not a guess', () => {
  assert.match(html, /\/v1\/dictionary\/search\?q=/);
  assert.match(html, /\/v1\/roots\/" \+ encodeURIComponent\(root\) \+ "\/occurrences/);
});

test('it refuses non-Arabic input instead of returning noise', () => {
  assert.match(html, /That is not Arabic script/);
});

test('a one letter word is allowed through', () => {
  // the Quran search required three characters; the word section must not repeat that
  const fn = html.slice(html.indexOf('async function runWordSearch'), html.indexOf('async function openRoot'));
  assert.doesNotMatch(fn, /length < 3/);
  assert.match(fn, /if \(!q\)/);
});

test('recent lookups are remembered, and only a few of them', () => {
  assert.match(html, /ilm_word_recent/);
  assert.match(html, /\.slice\(0, 6\)/);
});

test('a long root meaning is shortened rather than dumped', () => {
  assert.match(html, /function shortMeaning/);
  assert.match(html, /keep = 420/);
});

test('a hyphenated root is joined before the request', () => {
  // the dictionary prints ص-ب-ر; the occurrences endpoint answers 404 for that and 200 for صبر
  assert.match(html, /function joinedRoot/);
  assert.match(html, /replace\(\/\[\\s\\-\\u0640/);
  assert.match(html, /const root = joinedRoot\(rawRoot\)/);
});

test('an occurrence opens the surah it belongs to', () => {
  assert.match(html, /data-s="\$\{o\.surah_number\}"/);
  assert.match(html, /renderSurah\(view, s\)/);
});

test('the app version and the service worker cache move together', () => {
  const app = Number(/const APP_VERSION = "(\d+)";/.exec(html)[1]);
  const cache = Number(/ilm-daily-v(\d+)/.exec(sw)[1]);
  assert.ok(app >= 39, 'APP_VERSION should be 39 or later, got ' + app);
  assert.ok(cache >= 45, 'the cache name should be v45 or later, got ' + cache);
});

test('the section declares nothing that collides with another script block', () => {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const seen = new Map();
  for (const b of blocks) {
    for (const m of b.matchAll(/^(?:const|let)\s+([A-Za-z_$][\w$]*)/gm)) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  }
  const dupes = [...seen].filter(([, n]) => n > 1).map(([n]) => n);
  assert.deepStrictEqual(dupes, [], 'top-level names declared twice: ' + dupes.join(', '));
});
