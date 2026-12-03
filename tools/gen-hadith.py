#!/usr/bin/env python3
"""Rebuild the bundled hadith data from the Sunnah.com API.

Sunnah.com ask that an app never ships their API key: you fetch the data once,
keep your own copy, and refresh it periodically. That is exactly what this script
does. It writes one NDJSON file per collection in the shape the app already reads:

    {"n": <hadith number>, "b": <book number>, "g": <grade|null>,
     "w": <narrator|null>, "ar": <arabic text>, "en": <english text>}

Usage:
    SUNNAH_API_KEY=... python3 tools/gen-hadith.py                # default set
    SUNNAH_API_KEY=... python3 tools/gen-hadith.py bukhari hisn    # named ones
    python3 tools/gen-hadith.py --list                             # what the API has

Their limits are 5 requests/second and 5,000/day. Every call here is one book or
one page of a book, never one hadith, so a full rebuild stays well inside that.
"""

from __future__ import annotations

import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.sunnah.com/v1"
ROOT = Path(__file__).resolve().parent.parent
HADITH_DIR = ROOT / "hadith"
COLLECTIONS_FILE = HADITH_DIR / "collections.json"

# Collections the app bundles. The huge late compilations (Musnad Ahmad,
# Musannaf Ibn Abi Shayba, Bayhaqi, Hakim...) are deliberately absent: at ~170k
# hadith they would multiply the repo, and search for those lives server-side.
DEFAULT_TARGETS = [
    "bukhari", "muslim", "nasai", "abudawud", "tirmidhi", "ibnmajah",
    "nawawi40", "riyadussalihin", "bulugh", "adab", "shamail", "hisn",
    "forty", "thulathiyyat", "virtues", "mishkat", "darimi",
]

PAGE = 100
MIN_INTERVAL = 0.21  # 5 requests/second, with a little slack

_last_call = 0.0


def _get(path: str) -> dict | list:
    """One API call, throttled to stay under Sunnah.com's 5/second."""
    global _last_call
    wait = MIN_INTERVAL - (time.time() - _last_call)
    if wait > 0:
        time.sleep(wait)
    key = os.environ.get("SUNNAH_API_KEY")
    if not key:
        sys.exit("SUNNAH_API_KEY is not set")
    request = urllib.request.Request(
        API + path,
        headers={"x-api-key": key, "Accept": "application/json", "User-Agent": "ilm-daily-datagen"},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                _last_call = time.time()
                payload = json.loads(response.read().decode("utf-8"))
                return payload.get("data", payload)
        except urllib.error.HTTPError as error:
            _last_call = time.time()
            if error.code in (429, 500, 502, 503) and attempt < 3:
                time.sleep(2 ** attempt)
                continue
            if error.code == 404:
                return []
            raise
        except (urllib.error.URLError, TimeoutError):
            if attempt < 3:
                time.sleep(2 ** attempt)
                continue
            raise
    return []


def _page(path: str, limit: int = PAGE) -> list:
    """Every item behind a paginated endpoint."""
    items: list = []
    page = 1
    while True:
        chunk = _get(f"{path}{'&' if '?' in path else '?'}limit={limit}&page={page}")
        if not isinstance(chunk, list) or not chunk:
            return items
        items.extend(chunk)
        if len(chunk) < limit:
            return items
        page += 1


TAG = re.compile(r"<[^>]+>")
NARRATOR = re.compile(r"^\s*Narrated\s+([^:]{2,80}):")


def _plain(body: str) -> str:
    text = TAG.sub(" ", body or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _record(item: dict) -> dict | None:
    """Turn one API hadith into the app's compact record."""
    variants = item.get("hadith") or []
    arabic = next((v for v in variants if v.get("lang") == "ar"), None)
    english = next((v for v in variants if v.get("lang") == "en"), None)
    if not arabic and not english:
        return None
    en_text = _plain(english["body"]) if english else ""
    ar_text = _plain(arabic["body"]) if arabic else ""
    grade = None
    if english and english.get("grades"):
        grades = {g.get("grade") for g in english["grades"] if g.get("grade")}
        if grades:
            grade = ", ".join(sorted(grades))
    narrator = NARRATOR.match(en_text).group(1).strip() if NARRATOR.match(en_text) else None
    # Numbers are not always plain: Sahih Muslim splits one hadith into "8 a",
    # "8 b", "8 c". Parsing those as integers produced zeroes and collapsed most
    # of the collection, so the leading digits are the display number and the raw
    # strings are the identity.
    raw_number = str(item.get("hadithNumber", "")).strip()
    raw_book = str(item.get("bookNumber", "")).strip()
    number_match = re.match(r"(\d+)", raw_number)
    book_match = re.match(r"(\d+)", raw_book)
    return {
        "n": int(number_match.group(1)) if number_match else 0,
        "b": int(book_match.group(1)) if book_match else 0,
        "g": grade,
        "w": narrator,
        "ar": ar_text,
        "en": en_text,
        "_key": f"{raw_book}|{raw_number}",
    }


def fetch_collection(slug: str) -> list[dict]:
    meta = _get(f"/collections/{slug}")
    if not isinstance(meta, dict):
        print(f"  {slug}: no metadata, skipping")
        return []
    books = _page(f"/collections/{slug}/books")
    records: list[dict] = []
    # Hadith numbers restart inside each book in several collections, so the
    # identity of a hadith is (book, number). Keying on the number alone silently
    # threw away most of Sahih Muslim.
    seen: set[str] = set()

    def absorb(items: list) -> int:
        added = 0
        for item in items:
            record = _record(item)
            if not record:
                continue
            identity = record.pop("_key")
            if identity in seen:
                continue
            seen.add(identity)
            records.append(record)
            added += 1
        return added

    if books:
        for index, book in enumerate(books, 1):
            number = book.get("bookNumber", index)
            absorb(_page(f"/collections/{slug}/books/{number}/hadiths"))
    else:
        # Collections without a book structure still expose their hadiths under a
        # book number; try the first few and keep whichever answers.
        for number in range(1, 6):
            got = absorb(_page(f"/collections/{slug}/books/{number}/hadiths"))
            if got:
                break

    records.sort(key=lambda r: (r["b"], r["n"]))
    total = meta.get("totalHadith")
    print(f"  {slug}: {len(records)} hadith" + (f" of {total}" if total else "") +
          (f", books {len(books)}" if books else ""))
    if total and abs(len(records) - total) > max(3, total * 0.02):
        print(f"  ! {slug}: {total - len(records)} short of the published total")
    return records


def write_collection(slug: str, name: str, records: list[dict]) -> dict:
    HADITH_DIR.mkdir(exist_ok=True)
    path = HADITH_DIR / f"{slug}.ndjson"
    with path.open("w", encoding="utf-8") as handle:
        for record in records:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    megabytes = round(path.stat().st_size / 1_048_576, 1)
    print(f"  wrote {path.name}: {len(records)} hadith, {megabytes} MB")
    return {"slug": slug, "name": name, "total": len(records), "mb": megabytes}


def titles() -> dict[str, str]:
    out = {}
    for collection in _get("/collections") or []:
        english = next((c for c in collection.get("collection", []) if c.get("lang") == "en"), {})
        out[collection.get("name")] = english.get("title") or collection.get("name")
    return out


def main() -> None:
    args = sys.argv[1:]
    names = titles()
    if args and args[0] == "--list":
        for slug, title in names.items():
            print(f"{slug:16} {title}")
        return

    targets = args or DEFAULT_TARGETS
    catalogue = {c["slug"]: c for c in json.loads(COLLECTIONS_FILE.read_text())} if COLLECTIONS_FILE.exists() else {}
    written: list[dict] = []
    skipped: list[str] = []

    for slug in targets:
        print(f"→ {slug} ({names.get(slug, '?')})")
        try:
            records = fetch_collection(slug)
        except Exception as error:  # keep going: one bad collection must not stop the run
            print(f"  {slug}: failed ({error})")
            skipped.append(slug)
            continue
        if not records:
            print(f"  {slug}: nothing returned, keeping the bundled copy")
            skipped.append(slug)
            if slug in catalogue:
                written.append(catalogue[slug])
            continue
        written.append(write_collection(slug, names.get(slug, slug), records))

    # The catalogue describes what is on disk, not what this run happened to
    # touch: regenerating one collection must never drop the other entries.
    known_names = {c["slug"]: c["name"] for c in catalogue.values()}
    known_names.update(names)
    written = []
    for path in sorted(HADITH_DIR.glob("*.ndjson")):
        slug = path.stem
        count = sum(1 for _ in path.open("rb"))
        written.append({
            "slug": slug,
            "name": known_names.get(slug, slug),
            "total": count,
            "mb": round(path.stat().st_size / 1_048_576, 1),
        })
    written.sort(key=lambda c: -c["total"])
    COLLECTIONS_FILE.write_text(json.dumps(written, ensure_ascii=False) + "\n", encoding="utf-8")
    total = sum(c["total"] for c in written)
    print(f"\n{len(written)} collections, {total} hadith, catalogue rewritten")
    if skipped:
        print("kept or skipped: " + ", ".join(sorted(set(skipped))))


if __name__ == "__main__":
    main()
