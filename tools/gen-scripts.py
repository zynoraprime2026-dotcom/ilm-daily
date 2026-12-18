#!/usr/bin/env python3
"""Build the alternate-script Quran packs.

The app ships one Arabic edition (Uthmani) inside quran.js. A reader who wants the
IndoPak or the plain Imlaei script should not have to leave, so each becomes its own
lazy file: loaded only when that script is chosen, and never part of the shell.

Source: fawazahmed0/quran-api editions (ara-quranindopak, ara-quransimple), 6236 ayahs.
Output shape matches quran.js so the reader can swap text without new plumbing:
  var QURAN_INDOPAK = {"script":"indopak","surahs":[{"number":1,"ayahs":[[1,"..."],...]}]}
"""
import json
import urllib.request

EDITIONS = [
    ("indopak", "ara-quranindopak", "quran-indopak.js", "QURAN_INDOPAK"),
    ("simple", "ara-quransimple", "quran-simple.js", "QURAN_SIMPLE"),
]
BASE = "https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/%s.json"


def fetch(edition):
    with urllib.request.urlopen(BASE % edition, timeout=120) as r:
        return json.loads(r.read().decode())["quran"]


def build(ayahs):
    by_surah = {}
    for a in ayahs:
        by_surah.setdefault(a["chapter"], []).append((a["verse"], a["text"]))
    surahs = []
    for n in sorted(by_surah):
        rows = sorted(by_surah[n])
        surahs.append({"number": n, "ayahs": [[v, t] for v, t in rows]})
    return surahs


def main():
    for script, edition, out, var in EDITIONS:
        ayahs = fetch(edition)
        surahs = build(ayahs)
        total = sum(len(s["ayahs"]) for s in surahs)
        assert len(surahs) == 114, (script, len(surahs))
        assert total == 6236, (script, total)
        body = json.dumps({"script": script, "surahs": surahs}, ensure_ascii=False, separators=(",", ":"))
        with open(out, "w", encoding="utf-8") as f:
            f.write("var %s = %s;\n" % (var, body))
        print("%-10s %s -> %s (%d surahs, %d ayahs, %.1f MB)" % (script, edition, out, len(surahs), total, len(body) / 1e6))


if __name__ == "__main__":
    main()
