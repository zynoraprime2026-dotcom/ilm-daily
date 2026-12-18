#!/usr/bin/env python3
"""One-off patcher: styles for the word sheet, and the full reciter list."""
import io

p = 'index.html'
s = io.open(p, encoding='utf-8').read()

CSS = '''
/* Word sheet: one word, read properly. */
.wsheet-back { position: fixed; inset: 0; background: rgba(0,0,0,.55); display: flex; align-items: flex-end; justify-content: center; z-index: 90; padding: 0; }
.wsheet { background: var(--card); border: 1px solid var(--border); border-radius: 16px 16px 0 0; width: min(560px, 100%); max-height: 86vh; overflow: auto; padding: 18px 16px calc(18px + env(safe-area-inset-bottom)); position: relative; }
.wsheet-x { position: absolute; top: 10px; inset-inline-end: 10px; background: var(--card2); color: var(--fg); border: 1px solid var(--border); border-radius: 50%; width: 30px; height: 30px; cursor: pointer; }
.wsheet-ar { font-size: 34px; text-align: center; line-height: 1.6; margin-top: 6px; }
.wsheet-tl { text-align: center; color: var(--muted); font-style: italic; margin-top: 2px; }
.wsheet-tr { text-align: center; margin-top: 6px; font-size: 16px; }
.wsheet-rows { margin-top: 14px; border-top: 1px solid var(--border); }
.wsheet-row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 14px; }
.wsheet-row span { color: var(--muted); }
.wsheet-dict { margin-top: 12px; min-height: 8px; }
.wsheet-gloss { font-size: 15px; }
.wsheet-meta { color: var(--muted); font-size: 12px; margin-top: 4px; }
.wsheet-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.wbw-w[role="button"] { cursor: pointer; }
.wbw-w[role="button"]:hover { border-color: var(--gold); }
@media (min-width: 980px) { .wsheet-back { align-items: center; } .wsheet { border-radius: 16px; } }
'''
if '.wsheet-back' not in s:
    s = s.replace('</style>', CSS + '</style>', 1)

# Reciters: the API lists thirteen; the app used to hardcode four.
RECITER_FN = '''
// The API knows thirteen reciters; the app used to offer four. Fetched once,
// kept in localStorage, and merged so the four already known stay first.
const RECITER_CACHE_KEY = "ilm_reciters_cache";
async function hydrateReciters(sel) {
  if (!sel) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(RECITER_CACHE_KEY) || "[]"); } catch (e) { list = []; }
  if (!list.length) {
    try {
      const d = await api("/v1/reciters");
      list = (Array.isArray(d) ? d : (d.reciters || d.data || [])).filter(r => r && r.slug && r.name);
      if (list.length) localStorage.setItem(RECITER_CACHE_KEY, JSON.stringify(list));
    } catch (e) { return; }
  }
  if (!list.length) return;
  const current = sel.value;
  const known = Array.from(sel.options).map(o => o.value);
  const first = list.filter(r => known.includes(r.slug));
  const rest = list.filter(r => !known.includes(r.slug)).sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = first.concat(rest).map(r => `<option value="${esc(r.slug)}">${esc(r.name)}</option>`).join("")
    + `<option value="islam_sobhi">Islam Sobhi (full suras only)</option>`;
  sel.value = known.includes(current) || list.some(r => r.slug === current) ? current : (list[0] ? list[0].slug : current);
}
'''
if 'async function hydrateReciters' not in s:
    s = s.replace('// ---- Arabic script choice', RECITER_FN.strip() + '\n\n// ---- Arabic script choice', 1)

# call it once the reader is drawn
old = '''    const scriptSel = $("#scriptSel");'''
new = '''    hydrateReciters($("#reciter"));
    const scriptSel = $("#scriptSel");'''
assert old in s
s = s.replace(old, new, 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('patched: styles and reciters')
