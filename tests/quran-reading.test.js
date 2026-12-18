// The reader now offers three Arabic scripts, an Arabic-only mode, a word sheet
// with grammar and root, and the full reciter list. These pin the wiring, since
// the behaviour itself is verified in a real browser.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('three scripts are offered, and the two extra ones are separate files', () => {
  assert.match(html, /id="scriptSel"/);
  for (const value of ['uthmani', 'indopak', 'simple']) {
    assert.ok(html.includes(`value="${value}"`), 'missing script option ' + value);
  }
  assert.match(html, /file: "quran-indopak\.js", global: "QURAN_INDOPAK"/);
  assert.match(html, /file: "quran-simple\.js", global: "QURAN_SIMPLE"/);
  // lazy: injected on demand, never part of the shell
  assert.match(html, /document\.createElement\("script"\)/);
  assert.ok(!/<script src="quran-indopak\.js"><\/script>/.test(html), 'the IndoPak pack must not load with the shell');
});

test('the packs on disk are complete and in the same shape as quran.js', () => {
  for (const [file, variable] of [['quran-indopak.js', 'QURAN_INDOPAK'], ['quran-simple.js', 'QURAN_SIMPLE']]) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(text.startsWith('var ' + variable + ' = '), file + ' should declare ' + variable);
    const pack = JSON.parse(text.slice(text.indexOf('=') + 1).trim().replace(/;$/, ''));
    assert.strictEqual(pack.surahs.length, 114, file + ' should hold 114 surahs');
    const ayahs = pack.surahs.reduce((n, s) => n + s.ayahs.length, 0);
    assert.strictEqual(ayahs, 6236, file + ' should hold 6236 ayahs');
    const fatiha = pack.surahs[0];
    assert.strictEqual(fatiha.ayahs.length, 7);
    assert.ok(/[\u0600-\u06FF]/.test(fatiha.ayahs[0][1]), file + ' should carry Arabic');
  }
});

test('a missing script falls back to Uthmani instead of a blank ayah', () => {
  assert.match(html, /return scriptAyah\(sc, surah, a\.ayah_number\) \|\| a\.text_arabic;/);
});

test('Arabic only hides the translation, and remembers the choice', () => {
  assert.match(html, /id="arOnly"/);
  assert.match(html, /localStorage\.setItem\(AR_ONLY_KEY, arabicOnly\(\) \? "0" : "1"\)/);
  assert.match(html, /\$\{arabicOnly\(\) \? "" : `<div class="tr">/);
});

test('a word opens a sheet with grammar, root, and the way to its occurrences', () => {
  assert.match(html, /function openWordSheet\(w, surah, ayah\)/);
  assert.match(html, /<span>Grammar<\/span>/);
  assert.match(html, /<span>Root<\/span>/);
  assert.match(html, /id="wsheetRoot"/);
  assert.match(html, /openRoot\(view, root\)/);
  assert.match(html, /\/v1\/dictionary\/word\//);
  // escape must close it, and a failed dictionary call must not break the sheet
  assert.match(html, /if \(e\.key === "Escape"\) closeWordSheet\(\)/);
  assert.match(html, /\.catch\(\(\) => \{ dict\.innerHTML = ""; \}\)/);
  // every word cell is reachable by keyboard, not only by tap
  assert.match(html, /cell\.addEventListener\("keydown"/);
});

test('reciters come from the API, keeping the known four first and Sobhi last', () => {
  assert.match(html, /async function hydrateReciters\(sel\)/);
  assert.match(html, /api\("\/v1\/reciters"\)/);
  assert.match(html, /Islam Sobhi \(full suras only\)/);
  assert.match(html, /hydrateReciters\(\$\("#reciter"\)\)/);
});

test('every lazy pack is in the Vercel publish whitelist', () => {
  // public/ is built from a whitelist, so a file the app fetches but the build
  // never copies answers 404 in production while working perfectly in the repo.
  const build = fs.readFileSync(path.join(root, 'tools/build-static.js'), 'utf8');
  const listed = (build.match(/const FILES = \[([^\]]+)\]/) || [])[1] || '';
  for (const file of ['quran-indopak.js', 'quran-simple.js']) {
    assert.ok(listed.includes("'" + file + "'"), file + ' is fetched by the app but never published');
  }
});

test('the app version and the service worker cache move together', () => {
  const app = Number((html.match(/const APP_VERSION = "(\d+)"/) || [])[1]);
  const cache = Number((sw.match(/ilm-daily-v(\d+)/) || [])[1]);
  assert.ok(app >= 40, 'APP_VERSION should be 40 or later, got ' + app);
  assert.ok(cache >= 46, 'cache should be v46 or later, got ' + cache);
  assert.strictEqual(cache - app, 6, 'the two counters have drifted apart');
});
