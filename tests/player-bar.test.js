// The listening controls used to be buried in the Memorize card, so ordinary play had no
// repeat, no speed and no timer. These pin the surface and the safety rules.
const assert = require('node:assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('the player bar carries play, previous, next, repeat, speed and sleep', () => {
  for (const id of ['npBar', 'npWhere', 'npPrev', 'npPlay', 'npNext', 'npRepeat', 'npSpeed', 'npSleep', 'npClose']) {
    assert.ok(html.includes(`id="${id}"`), 'missing control ' + id);
  }
});

test('repeat offers 1, 3, 5 and endless, and the count is honoured before advancing', () => {
  assert.match(html, /<option value="1">1&#215;<\/option><option value="3">3&#215;<\/option><option value="5">5&#215;<\/option><option value="0">&#8734;<\/option>/);
  assert.match(html, /const each = qRepeatEach\(\);/);
  assert.match(html, /if \(!full && \(each === 0 \|\| run\.rep < each\)\)/);
});

test('speed is applied to the audio and remembered', () => {
  assert.match(html, /qAudio\.playbackRate = qSpeed\(\)/);
  assert.match(html, /localStorage\.setItem\(Q_SPEED_KEY, sp\.value\)/);
});

test('the sleep timer fades before it stops, and can end at the surah instead', () => {
  assert.match(html, /setTimeout\(\(\) => fadeAndStop\(\), minutes \* 60000\)/);
  assert.match(html, /a\.volume = Math\.max\(0, from \* \(1 - i \/ 8\)\)/);
  assert.match(html, /sleepMode = "surah"/);
  assert.match(html, /if \(wasLast && sleepMode === "surah"\) \{ fadeAndStop\(\); return; \}/);
  assert.match(html, /<button data-min="0">End of this surah<\/button>/);
});

test('the position is saved and offered back as Continue listening', () => {
  assert.match(html, /saveResume\(run\.surah, run\.ayah, run\.name\)/);
  assert.match(html, /id="resumeListen"/);
  assert.match(html, /localStorage\.setItem\(Q_RESUME_KEY/);
});

test('the lock screen can step back and forward', () => {
  assert.match(html, /setActionHandler\("previoustrack", \(\) => npStep\(-1\)\)/);
  assert.match(html, /setActionHandler\("nexttrack", \(\) => npStep\(1\)\)/);
});

test('stopping playback hides the bar instead of leaving a dead control', () => {
  assert.match(html, /npHide\(\);/);
  assert.match(html, /on\("npClose", \(\) => \{ clearSleep\(\); stopQuranAudio\(\); npHide\(\); \}\)/);
});

test('the app version and the service worker cache move together', () => {
  const app = Number((html.match(/APP_VERSION = "(\d+)"/) || [])[1]);
  const cache = Number((sw.match(/ilm-daily-v(\d+)/) || [])[1]);
  assert.ok(app >= 41, 'APP_VERSION should be 41 or later, got ' + app);
  assert.ok(cache >= 47, 'cache name should be v47 or later, got ' + cache);
});
