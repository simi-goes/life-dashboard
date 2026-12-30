"""Fill data/book_pages.csv with page counts looked up by ISBN. Run locally; needs internet.

    python -m pipeline.fetch_pages data/reading.csv data/book_pages.csv

Sources, in order: Open Library by ISBN (batched), Google Books by ISBN, then a title and author
search on both for whatever is left. The `source` column says which one answered: `isbn` is an exact
edition, `title` is the best match for the book, which can be a different edition, so treat it as close.
Rows already in the output file are never overwritten, so manual corrections stick (set source to `manual`).
Standard library only.
"""
from __future__ import annotations

import csv
import json
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ISBN_RE = re.compile(r"97[89]\d{10}|\d{9}[\dX]")
BATCH = 20
MIN_PAGES, MAX_PAGES = 20, 3000   # anything outside this is almost certainly a bad record


def ssl_context() -> ssl.SSLContext:
    """python.org builds on macOS ship without root certificates; use certifi's if it is installed."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "life-dashboard/1.0 (personal project)"})
    with urllib.request.urlopen(req, timeout=30, context=ssl_context()) as r:
        return json.load(r)


def read_books(reading_csv: Path) -> dict[str, tuple[str, str]]:
    """ISBN -> (title, first author) for every row with a usable ISBN."""
    out: dict[str, tuple[str, str]] = {}
    with reading_csv.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            isbn = (row.get("ISBN/UID") or "").strip()
            if ISBN_RE.fullmatch(isbn):
                out.setdefault(isbn, ((row.get("Title") or "").strip(),
                                      (row.get("Authors") or "").split(",")[0].strip()))
    return out


def load_existing(path: Path) -> dict[str, tuple[str, int, str]]:
    if not path.exists():
        return {}
    with path.open(newline="", encoding="utf-8") as f:
        return {r["isbn"].strip(): (r.get("title", ""), int(r["pages"]), (r.get("source") or "isbn").strip())
                for r in csv.DictReader(f) if r.get("isbn") and (r.get("pages") or "").strip().isdigit()}


def plausible(n) -> int | None:
    return int(n) if isinstance(n, (int, float)) and MIN_PAGES <= n <= MAX_PAGES else None


def open_library(isbns: list[str], fetch=http_json) -> dict[str, int]:
    found: dict[str, int] = {}
    for i in range(0, len(isbns), BATCH):
        chunk = isbns[i:i + BATCH]
        keys = ",".join(f"ISBN:{x}" for x in chunk)
        try:
            data = fetch(f"https://openlibrary.org/api/books?bibkeys={keys}&jscmd=data&format=json")
        except Exception as e:   # one bad batch should not lose the rest; Google Books gets a go at these
            print(f"  Open Library batch failed ({type(e).__name__}: {e}); will try Google Books")
            continue
        for isbn in chunk:
            pages = plausible((data.get(f"ISBN:{isbn}") or {}).get("number_of_pages"))
            if pages:
                found[isbn] = pages
        time.sleep(0.5)
    return found


def google_books(isbns: list[str], fetch=http_json) -> dict[str, int]:
    found: dict[str, int] = {}
    for isbn in isbns:
        url = "https://www.googleapis.com/books/v1/volumes?" + urllib.parse.urlencode({"q": f"isbn:{isbn}", "maxResults": 1})
        try:
            items = fetch(url).get("items") or []
        except Exception as e:
            print(f"  Google Books failed for {isbn} ({type(e).__name__}); skipping")
            continue
        pages = plausible(items[0].get("volumeInfo", {}).get("pageCount")) if items else None
        if pages:
            found[isbn] = pages
        time.sleep(0.4)
    return found


def norm(t: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", re.sub(r"[:(].*", "", t.lower())).strip()


def same_title(a: str, b: str) -> bool:
    a, b = norm(a), norm(b)
    return bool(a) and bool(b) and (a == b or a in b or b in a)


def by_title(books: dict[str, tuple[str, str]], fetch=http_json) -> dict[str, int]:
    """Best-match page count for the book itself, ignoring edition. books: isbn -> (title, author)."""
    found: dict[str, int] = {}
    for isbn, (title, author) in books.items():
        try:
            q = urllib.parse.urlencode({"title": norm(title), "author": author, "limit": 5,
                                        "fields": "title,number_of_pages_median"})
            for d in fetch(f"https://openlibrary.org/search.json?{q}").get("docs", []):
                pages = plausible(d.get("number_of_pages_median"))
                if pages and same_title(title, d.get("title", "")):
                    found[isbn] = pages
                    break
            if isbn in found:
                time.sleep(0.4)
                continue
            q = urllib.parse.urlencode({"q": f'intitle:"{norm(title)}" inauthor:"{author}"', "maxResults": 5})
            for it in fetch(f"https://www.googleapis.com/books/v1/volumes?{q}").get("items", []):
                info = it.get("volumeInfo", {})
                pages = plausible(info.get("pageCount"))
                if pages and same_title(title, info.get("title", "")):
                    found[isbn] = pages
                    break
        except Exception as e:
            print(f"  title search failed for {title} ({type(e).__name__}); skipping")
        time.sleep(0.4)
    return found


def lookup(isbns: list[str], books=None, ol=open_library, gb=google_books, bt=by_title) -> dict[str, tuple[int, str]]:
    """ISBN -> (pages, source)."""
    found = {i: (p, "isbn") for i, p in ol(isbns).items()}
    rest = [i for i in isbns if i not in found]
    found.update({i: (p, "isbn") for i, p in gb(rest).items()})
    rest = [i for i in isbns if i not in found]
    if books and rest:
        found.update({i: (p, "title") for i, p in bt({i: books[i] for i in rest}).items()})
    return found


def main(reading_csv: str, pages_csv: str) -> None:
    books = read_books(Path(reading_csv))
    out_path = Path(pages_csv)
    have = load_existing(out_path)
    todo = [i for i in books if i not in have]
    print(f"{len(books)} books with an ISBN, {len(have)} already in {out_path.name}, {len(todo)} to look up")
    found = lookup(todo, books) if todo else {}
    rows = {**have, **{i: (books[i][0], p, src) for i, (p, src) in found.items()}}
    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["isbn", "title", "pages", "source"])
        for isbn in sorted(rows, key=lambda i: rows[i][0].lower()):
            w.writerow([isbn, *rows[isbn]])
    missing = [i for i in todo if i not in found]
    exact = sum(1 for _, src in found.values() if src == "isbn")
    print(f"found {len(found)} new page counts ({exact} by ISBN, {len(found) - exact} by title); {len(missing)} not found")
    for i in missing:
        print(f"  missing: {books[i][0]} ({i})")
    if missing:
        print("Add these by hand to the csv (source: manual) if you want them sized exactly; the rest use the median.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])