// The proxy is the only place Ilm Daily touches a metered API, so its guards are tested:
// it fails closed without its own key, refuses a wrong caller, validates the reference, and
// never reports success when sunnah.com did not answer.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const handlerPath = path.join(__dirname, '..', 'api', 'sunnah.js');

function load() {
  delete require.cache[require.resolve(handlerPath)];
  return require(handlerPath);
}

function fakeRes() {
  const out = { statusCode: 0, body: null, headers: {} };
  out.setHeader = (k, v) => { out.headers[k] = v; };
  out.status = (c) => { out.statusCode = c; return out; };
  out.json = (b) => { out.body = b; return out; };
  return out;
}

function fakeReq(query = {}, headers = {}, method = 'GET') {
  return { method, query, headers };
}

function stubFetch(impl) {
  const saved = global.fetch;
  global.fetch = impl;
  return () => { global.fetch = saved; };
}

test('fails closed when the proxy key is not configured', async () => {
  delete process.env.ILM_SUNNAH_PROXY_KEY;
  process.env.SUNNAH_API_KEY = 'x';
  const res = fakeRes();
  await load()(fakeReq({ collection: 'bukhari', book: 1, number: '1' }, {}), res);
  assert.strictEqual(res.statusCode, 503);
  assert.match(res.body.error, /proxy key is not configured/);
});

test('refuses a caller without the key, and a wrong one', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  process.env.SUNNAH_API_KEY = 'x';
  const handler = load();
  const a = fakeRes();
  await handler(fakeReq({ collection: 'bukhari', book: 1, number: '1' }, {}), a);
  assert.strictEqual(a.statusCode, 403);
  const b = fakeRes();
  await handler(fakeReq({ collection: 'bukhari', book: 1, number: '1' }, { 'x-proxy-key': 'wrong-value!' }), b);
  assert.strictEqual(b.statusCode, 403);
});

test('says so when the sunnah credential is missing', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  delete process.env.SUNNAH_API_KEY;
  const res = fakeRes();
  await load()(fakeReq({ collection: 'bukhari', book: 1, number: '1' }, { 'x-proxy-key': 'secret-value' }), res);
  assert.strictEqual(res.statusCode, 503);
  assert.match(res.body.error, /not configured/);
});

test('validates the reference before spending a request', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  process.env.SUNNAH_API_KEY = 'x';
  const handler = load();
  let called = 0;
  const restore = stubFetch(async () => { called++; return { ok: true, status: 200, json: async () => ({}) }; });
  const badCollection = fakeRes();
  await handler(fakeReq({ collection: 'nope', book: 1, number: '1' }, { 'x-proxy-key': 'secret-value' }), badCollection);
  assert.strictEqual(badCollection.statusCode, 400);
  const noBook = fakeRes();
  await handler(fakeReq({ collection: 'bukhari', book: 0, number: '1' }, { 'x-proxy-key': 'secret-value' }), noBook);
  assert.strictEqual(noBook.statusCode, 400);
  const noNumber = fakeRes();
  await handler(fakeReq({ collection: 'bukhari', book: 1, number: '' }, { 'x-proxy-key': 'secret-value' }), noNumber);
  assert.strictEqual(noNumber.statusCode, 400);
  restore();
  assert.strictEqual(called, 0);
});

test('reads the narrator out of the English body', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  process.env.SUNNAH_API_KEY = 'x';
  const restore = stubFetch(async (url, opts) => {
    assert.match(url, /\/collections\/bukhari\/books\/1\/hadiths\/1$/);
    assert.strictEqual(opts.headers['X-API-Key'], 'x');
    return { ok: true, status: 200, json: async () => ({ data: [{ hadith: [{ lang: 'en', body: 'Narrated Umar bin al-Khattab: I heard the Messenger...' }] }] }) };
  });
  const res = fakeRes();
  await load()(fakeReq({ collection: 'bukhari', book: 1, number: '1' }, { 'x-proxy-key': 'secret-value' }), res);
  restore();
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.narrator, 'Umar bin al-Khattab');
});

test('a missing hadith is a 404, not a success', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  process.env.SUNNAH_API_KEY = 'x';
  const restore = stubFetch(async () => ({ ok: false, status: 404, json: async () => ({}) }));
  const res = fakeRes();
  await load()(fakeReq({ collection: 'bukhari', book: 1, number: '999999' }, { 'x-proxy-key': 'secret-value' }), res);
  restore();
  assert.strictEqual(res.statusCode, 404);
});

test('rejects a method other than GET', async () => {
  process.env.ILM_SUNNAH_PROXY_KEY = 'secret-value';
  process.env.SUNNAH_API_KEY = 'x';
  const res = fakeRes();
  await load()(fakeReq({}, { 'x-proxy-key': 'secret-value' }, 'POST'), res);
  assert.strictEqual(res.statusCode, 405);
});
