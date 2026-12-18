// sunnah.com narrator lookup, kept server-side so the API credential never reaches a browser.
//
// Ilm Daily is a static shell, so this is the only place in the project where a request can
// carry a secret. It answers one question: for a collection, book and hadith number we already
// hold, what is the narrator in sunnah.com's own text?
//
// Guarded by ILM_SUNNAH_PROXY_KEY (a caller must send it as x-proxy-key). With no such value
// configured the route fails closed rather than becoming an open proxy for a metered API.

const BASE = 'https://api.sunnah.com/v1';
const COLLECTIONS = ['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah'];

// A tiny per-instance guard: sunnah.com allows two requests a second, and this function is
// reachable from the internet, so a burst must not be able to spend the daily budget.
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 60;
let windowStart = 0;
let used = 0;

function underLimit() {
  const now = Date.now();
  if (now - windowStart > WINDOW_MS) { windowStart = now; used = 0; }
  used++;
  return used <= MAX_PER_WINDOW;
}

function extractNarrator(text) {
  const body = String(text || '').trim();
  const m = body.match(/^Narrated\s+(.{2,120}?):/);
  if (m) return m[1].trim();
  const alt = body.match(/^It was narrated (?:from|that)\s+(.{2,120}?)\s+(?:said|that)\b/i);
  return alt ? alt[1].trim() : null;
}

function englishBody(payload) {
  const row = payload && Array.isArray(payload.data) ? payload.data[0] : null;
  const list = row && Array.isArray(row.hadith) ? row.hadith : [];
  const eng = list.find((h) => /^en/i.test(String(h.lang || ''))) || list[0] || null;
  return eng ? String(eng.body || '') : '';
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'GET only' });
    return;
  }

  const expected = String(process.env.ILM_SUNNAH_PROXY_KEY || '');
  if (!expected) {
    res.status(503).json({ ok: false, error: 'proxy key is not configured' });
    return;
  }
  const given = String((req.headers && req.headers['x-proxy-key']) || '');
  if (!given || given.length !== expected.length) {
    res.status(403).json({ ok: false, error: 'proxy key required' });
    return;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  if (diff !== 0) {
    res.status(403).json({ ok: false, error: 'proxy key required' });
    return;
  }

  const key = String(process.env.SUNNAH_API_KEY || '').trim();
  // A shape check, never the value: it separates "the paste was wrong" from "sunnah.com says no".
  if (String((req.query && req.query.diag) || '') === '1') {
    res.status(200).json({
      ok: true,
      diag: true,
      present: key.length > 0,
      length: key.length,
      cleanCharset: /^[A-Za-z0-9._-]+$/.test(key),
      hadSurroundingSpace: String(process.env.SUNNAH_API_KEY || '') !== String(process.env.SUNNAH_API_KEY || '').trim(),
      proxyKeyConfigured: String(process.env.ILM_SUNNAH_PROXY_KEY || '').length > 0
    });
    return;
  }
  if (!key) {
    res.status(503).json({ ok: false, error: 'sunnah.com access is not configured' });
    return;
  }
  if (!underLimit()) {
    res.status(429).json({ ok: false, error: 'rate limited, try again in a minute' });
    return;
  }

  const collection = String((req.query && req.query.collection) || '').toLowerCase();
  const book = Number((req.query && req.query.book) || 0);
  const number = String((req.query && req.query.number) || '').trim();
  if (!COLLECTIONS.includes(collection)) {
    res.status(400).json({ ok: false, error: 'collection not on sunnah.com: ' + collection });
    return;
  }
  if (!Number.isFinite(book) || book <= 0) {
    res.status(400).json({ ok: false, error: 'book number required' });
    return;
  }
  if (!number) {
    res.status(400).json({ ok: false, error: 'hadith number required' });
    return;
  }

  const url = BASE + '/collections/' + collection + '/books/' + book + '/hadiths/' + encodeURIComponent(number);
  // Some deployments of the service answer 403 to a request that lacks a browser-ish agent, and
  // a key is sometimes expected as a bearer. Each shape is tried in turn and the first that is
  // not a flat refusal wins, so a working arrangement is found rather than assumed.
  const attempts = [
    { name: 'x-api-key', headers: { 'X-API-Key': key, Accept: 'application/json', 'User-Agent': 'IlmDaily/1.0 (+https://ilm-daily.vercel.app)' } },
    { name: 'bearer', headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'User-Agent': 'IlmDaily/1.0 (+https://ilm-daily.vercel.app)' } }
  ];
  let upstream = null;
  let usedShape = null;
  for (const attempt of attempts) {
    try {
      const r = await fetch(url, { headers: attempt.headers });
      upstream = r;
      usedShape = attempt.name;
      if (r.status !== 401 && r.status !== 403) break;
    } catch (e) {
      upstream = null;
    }
  }
  if (!upstream) {
    res.status(502).json({ ok: false, error: 'sunnah.com unreachable' });
    return;
  }
  if (upstream.status === 401 || upstream.status === 403) {
    // 401 means sunnah.com did not recognise the value at all; 403 means it knows the key but
    // will not serve this resource. The difference is what the owner needs to see, so it is
    // reported rather than flattened into one message.
    res.status(502).json({
      ok: false,
      error: 'sunnah.com refused the access value (tried ' + attempts.map((a) => a.name).join(', ') + ')',
      upstream: upstream.status,
      shape: usedShape
    });
    return;
  }
  if (upstream.status === 404) {
    res.status(404).json({ ok: false, error: 'not found on sunnah.com' });
    return;
  }
  if (!upstream.ok) {
    res.status(502).json({ ok: false, error: 'sunnah.com answered ' + upstream.status });
    return;
  }

  let payload = null;
  try { payload = await upstream.json(); } catch (e) { payload = null; }
  const body = englishBody(payload);
  if (!body) {
    res.status(404).json({ ok: false, error: 'no English text in the response' });
    return;
  }
  res.status(200).json({ ok: true, collection, book, number, shape: usedShape, narrator: extractNarrator(body), body });
};
