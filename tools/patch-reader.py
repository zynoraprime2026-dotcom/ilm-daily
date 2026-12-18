#!/usr/bin/env python3
"""One-off patcher: script selector, Arabic-only mode, clickable words in the reader."""
import io

p = 'index.html'
s = io.open(p, encoding='utf-8').read()
orig = s

# 1. toolbar: script select + Arabic-only toggle, right after the reciter select
rec_end = '</select>\n          <button class="btn" id="playSurah">'
assert rec_end in s, 'reciter select anchor missing'
s = s.replace(rec_end, '''</select>
          <select id="scriptSel" aria-label="Arabic script" title="Which Arabic script to read">
            <option value="uthmani"${(localStorage.getItem("ilm_script")||"uthmani")==="uthmani"?" selected":""}>Uthmani script</option>
            <option value="indopak"${localStorage.getItem("ilm_script")==="indopak"?" selected":""}>IndoPak script</option>
            <option value="simple"${localStorage.getItem("ilm_script")==="simple"?" selected":""}>Imlaei (plain) script</option>
          </select>
          <button class="btn ghost" id="arOnly" aria-pressed="${localStorage.getItem("ilm_ar_only")==="1"}">${localStorage.getItem("ilm_ar_only")==="1" ? "Arabic only \\u2713" : "Arabic only"}</button>
          <button class="btn" id="playSurah">''', 1)

# 2. ayah row: alternate script text, optional translation
old_row = '''          <div class="ar">${esc(a.text_arabic)}</div>
          <div class="tr">${esc(a.translation)}</div>'''
new_row = '''          <div class="ar">${esc(ayahText(n, a))}</div>
          ${arabicOnly() ? "" : `<div class="tr">${esc(a.translation)}</div>`}'''
assert old_row in s, 'ayah row anchor missing'
s = s.replace(old_row, new_row, 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('patched: toolbar' if s != orig else 'nothing changed')
