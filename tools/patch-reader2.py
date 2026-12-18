#!/usr/bin/env python3
"""One-off patcher: script packs, Arabic-only mode, word sheet with grammar and root."""
import io

p = 'index.html'
s = io.open(p, encoding='utf-8').read()

HELPERS = r'''
// ---- Arabic script choice -------------------------------------------------
// Uthmani ships in quran.js. IndoPak and the plain Imlaei script are separate
// files, fetched only when chosen, so nobody pays for a script they do not read.
const SCRIPT_KEY = "ilm_script", AR_ONLY_KEY = "ilm_ar_only";
const SCRIPT_PACKS = {
  indopak: { file: "quran-indopak.js", global: "QURAN_INDOPAK", label: "IndoPak" },
  simple: { file: "quran-simple.js", global: "QURAN_SIMPLE", label: "Imlaei" }
};
const scriptCache = {};
function curScript() { return localStorage.getItem(SCRIPT_KEY) || "uthmani"; }
function arabicOnly() { return localStorage.getItem(AR_ONLY_KEY) === "1"; }
function scriptLabel() { return curScript() === "uthmani" ? "Uthmani" : (SCRIPT_PACKS[curScript()] || {}).label || "Uthmani"; }
function loadScriptPack(name) {
  const meta = SCRIPT_PACKS[name];
  if (!meta) return Promise.resolve(null);
  if (scriptCache[name]) return Promise.resolve(scriptCache[name]);
  if (window[meta.global]) { scriptCache[name] = window[meta.global]; return Promise.resolve(scriptCache[name]); }
  return new Promise((resolve) => {
    const el = document.createElement("script");
    el.src = meta.file;
    el.onload = () => { scriptCache[name] = window[meta.global] || null; resolve(scriptCache[name]); };
    el.onerror = () => resolve(null);
    document.head.appendChild(el);
  });
}
function scriptAyah(name, surah, ayah) {
  const pack = scriptCache[name];
  if (!pack || !Array.isArray(pack.surahs)) return "";
  const s = pack.surahs.find(x => x.number === +surah);
  if (!s) return "";
  const row = s.ayahs.find(r => r[0] === +ayah);
  return row ? row[1] : "";
}
function ayahText(surah, a) {
  const sc = curScript();
  if (sc === "uthmani") return a.text_arabic;
  return scriptAyah(sc, surah, a.ayah_number) || a.text_arabic;
}

// ---- One word, in detail -------------------------------------------------
// The grid already showed grammar and root in small type. Tapping a word now
// opens it properly: meaning, grammar, root, and the way into every occurrence.
let wordSheetEl = null;
function closeWordSheet() {
  if (wordSheetEl) { wordSheetEl.remove(); wordSheetEl = null; }
  document.removeEventListener("keydown", wordSheetKey);
}
function wordSheetKey(e) { if (e.key === "Escape") closeWordSheet(); }
function openWordSheet(w, surah, ayah) {
  closeWordSheet();
  const root = w.root_arabic || "";
  const box = document.createElement("div");
  box.className = "wsheet-back";
  box.innerHTML = `
    <div class="wsheet" role="dialog" aria-modal="true" aria-label="Word detail">
      <button class="wsheet-x" aria-label="Close">✕</button>
      <div class="wsheet-ar" dir="rtl">${esc(w.text_arabic || "")}</div>
      <div class="wsheet-tl">${esc(w.transliteration || "")}</div>
      <div class="wsheet-tr">${esc(w.translation || "")}</div>
      <div class="wsheet-rows">
        ${w.part_of_speech ? `<div class="wsheet-row"><span>Grammar</span><b>${esc(w.part_of_speech)}</b></div>` : ""}
        ${root ? `<div class="wsheet-row"><span>Root</span><b dir="rtl">${esc(root)}</b></div>` : ""}
        <div class="wsheet-row"><span>Where</span><b>${surah}:${ayah}</b></div>
      </div>
      <div id="wsheetDict" class="wsheet-dict"><div class="loading">Looking up the meaning…</div></div>
      <div class="wsheet-actions">
        ${w.audio_url ? `<button class="btn ghost" id="wsheetPlay">▶ Play word</button>` : ""}
        ${root ? `<button class="btn" id="wsheetRoot">See every occurrence</button>` : ""}
      </div>
    </div>`;
  document.body.appendChild(box);
  wordSheetEl = box;
  box.addEventListener("click", (e) => { if (e.target === box) closeWordSheet(); });
  box.querySelector(".wsheet-x").addEventListener("click", closeWordSheet);
  document.addEventListener("keydown", wordSheetKey);
  const play = box.querySelector("#wsheetPlay");
  if (play) play.addEventListener("click", () => playWordClip(play, w.audio_url));
  const toRoot = box.querySelector("#wsheetRoot");
  if (toRoot) toRoot.addEventListener("click", () => {
    closeWordSheet();
    const btn = document.querySelector('.tab[data-tab="word"]');
    if (btn) btn.click();
    const view = document.querySelector("#view");
    if (view) { renderWord(view); openRoot(view, root); }
  });
  // The dictionary is a second, richer opinion on the same word: a gloss and the
  // count of occurrences. Its absence must never break the sheet.
  const dict = box.querySelector("#wsheetDict");
  const lookup = root || w.text_arabic || "";
  api("/v1/dictionary/word/" + encodeURIComponent(lookup)).then((d) => {
    const e0 = (d.entries || [])[0];
    const occ = d.quran_occurrences_of_root;
    if (!e0 && !occ) { dict.innerHTML = ""; return; }
    dict.innerHTML = `
      ${e0 && e0.gloss_en ? `<div class="wsheet-gloss">${esc(String(e0.gloss_en).split(";")[0])}</div>` : ""}
      <div class="wsheet-meta">${e0 && e0.pos ? esc(e0.pos) : ""}${occ ? (e0 && e0.pos ? " · " : "") + occ + " in the Quran" : ""}</div>`;
  }).catch(() => { dict.innerHTML = ""; });
}
'''

anchor = 'async function toggleWords(el, surah, ayah) {'
assert anchor in s
s = s.replace(anchor, HELPERS.strip() + '\n\n' + anchor, 1)

# word cards become tappable
old_card = '''          <div class="wbw-w">
            ${w.a ? `<button class="wbw-play" data-clip="${esc(w.a)}" aria-label="Play this word">▶</button>` : ""}'''
new_card = '''          <div class="wbw-w" role="button" tabindex="0" data-wi="${data.words.indexOf(w)}">
            ${w.a ? `<button class="wbw-play" data-clip="${esc(w.a)}" aria-label="Play this word">▶</button>` : ""}'''
assert old_card in s
s = s.replace(old_card, new_card, 1)

# wire the taps after the play buttons
old_wire = '''    el.querySelectorAll(".wbw-play").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      playWordClip(b, b.dataset.clip);
    }));'''
new_wire = '''    el.querySelectorAll(".wbw-play").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      playWordClip(b, b.dataset.clip);
    }));
    el.querySelectorAll(".wbw-w").forEach(cell => {
      const open = (ev) => {
        ev.stopPropagation();
        const w = data.words[Number(cell.dataset.wi)];
        if (w) openWordSheet(w, surah, ayah);
      };
      cell.addEventListener("click", open);
      cell.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(ev); } });
    });'''
assert old_wire in s
s = s.replace(old_wire, new_wire, 1)

# renderSurah: load the chosen script before drawing, and wire the new controls
old_load = '''    if (!packed) throw new Error("This surah is missing from the bundled Quran");'''
new_load = '''    if (!packed) throw new Error("This surah is missing from the bundled Quran");
    if (curScript() !== "uthmani") await loadScriptPack(curScript()).catch(() => null);'''
assert old_load in s
s = s.replace(old_load, new_load, 1)

old_ctrl = '''    $("#reciter").addEventListener("change", e => {'''
new_ctrl = '''    const scriptSel = $("#scriptSel");
    if (scriptSel) scriptSel.addEventListener("change", async (e) => {
      localStorage.setItem(SCRIPT_KEY, e.target.value);
      if (e.target.value !== "uthmani") await loadScriptPack(e.target.value);
      renderSurah(view, n);
    });
    const arOnlyBtn = $("#arOnly");
    if (arOnlyBtn) arOnlyBtn.addEventListener("click", () => {
      localStorage.setItem(AR_ONLY_KEY, arabicOnly() ? "0" : "1");
      renderSurah(view, n);
    });
    $("#reciter").addEventListener("change", e => {'''
assert old_ctrl in s
s = s.replace(old_ctrl, new_ctrl, 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('patched: script packs, word sheet, controls')
