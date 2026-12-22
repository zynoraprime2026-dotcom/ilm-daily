// Recitation downloads must be visible where the reader looks, and removable per
// reciter rather than all-or-nothing.
const test = require('node:test');
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('a saved surah is marked in the list, not only inside the surah', () => {
  assert.match(html, /function dlBadge\(surah\)/);
  assert.match(html, /<span class="sar">\$\{s\.name_arabic\}<\/span>\s*\n\s*\$\{dlBadge\(s\.number\)\}/);
});

test('the badge distinguishes this reciter from another one', () => {
  const fn = html.match(/function dlBadge\(surah\) \{[\s\S]*?\n\}/)[0];
  assert.match(fn, /rs\.includes\(curReciter\(\)\)/);
  assert.match(fn, /Saved for " \+ rs\.map\(reciterName\)\.join\(", "\)/);
});

test('reciter keys split from the right, so islam_sobhi survives', () => {
  const fn = html.match(/function savedRecitersFor\(surah\) \{[\s\S]*?\n\}/)[0];
  assert.match(fn, /endsWith\(tail\)/);
  assert.match(fn, /slice\(0, -tail\.length\)/);
});

test('the manager groups by reciter and can remove one surah or one reciter', () => {
  assert.match(html, /async function openRecitationManager\(\)/);
  const fn = html.match(/async function openRecitationManager\(\) \{[\s\S]*?\n\}\n/)[0];
  assert.match(fn, /lastIndexOf\("_"\)/, 'the slug may contain an underscore');
  assert.match(fn, /class="rc-chip" data-rec=/);
  assert.match(fn, /class="btn ghost rc-all" data-rec=/);
  assert.match(fn, /Removing frees the space immediately/);
});

test('removal only deletes this reciter\u2019s copies of that surah', () => {
  const fn = html.match(/async function removeReciterSurah\(reciter, surah\) \{[\s\S]*?\n\}/)[0];
  assert.match(fn, /u\.includes\("reciter=" \+ reciter\)/);
  assert.match(fn, /delete off\[reciter \+ "_" \+ surah\]/);
});

test('the storage card offers the manager only when something is saved', () => {
  assert.match(html, /if \(inv\.audio\) parts\.push\(`<div class="row"[\s\S]*?id="rcOpen"/);
  assert.match(html, /rcOpen\.addEventListener\("click", openRecitationManager\)/);
});

test('the app version and the service worker cache move together', () => {
  const app = +(html.match(/const APP_VERSION = "(\d+)"/) || [])[1];
  const cache = +(fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/ilm-daily-v(\d+)/) || [])[1];
  assert.ok(app >= 42, 'APP_VERSION should be 42 or later, got ' + app);
  assert.ok(cache >= 48, 'the cache name should be v48 or later, got ' + cache);
});
