#!/usr/bin/env python3
"""Adds every Apple Books ebook by the poets already on the watchlist.

Each run handles a slice of poets (the ones checked longest ago first), so the whole list is
refreshed every few days without hammering Apple. New books are saved with src "found", a type
("poetry" or "prose") and a quick language guess. A second pass opens new books' pages a few
hundred at a time to confirm language and publisher; books from public-domain reprint outfits
are dropped and remembered in data/excluded.json so they never come back.
"""
import os, re, sys, time, datetime, unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check import load, save, get, page_info, likely_reprint, kind_of, guess_lang  # noqa: E402

MAX_POETS = int(os.environ.get("MAX_POETS", "150"))
MAX_PAGES = int(os.environ.get("MAX_PAGES", "1200"))


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z ]+", " ", s).split()


def same_person(poet, artist):
    """True when Apple's artist name is this poet (surname and first initial match)."""
    p, a = norm(poet), norm(artist)
    if not p or not a:
        return False
    return p[-1] in a and (len(p) == 1 or any(w[0] == p[0][0] for w in a if w != p[-1]))


def load_opt(name, default):
    try:
        return load(name)
    except (OSError, ValueError):
        return default


def save_all(books, prices, hist, poets, excluded):
    save("books.json", books); save("prices.json", prices); save("history.json", hist)
    save("poets.json", poets); save("excluded.json", excluded)


def main():
    today = datetime.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    books, prices, hist = load("books.json"), load("prices.json"), load("history.json")
    poets = load_opt("poets.json", {})
    excluded = load_opt("excluded.json", {})

    # 1. Which Apple artist IDs belong to each poet (from the books on the original sheets)
    by_poet = {}
    for i, b in books.items():
        if b.get("src") != "found" and (b.get("src") != "mine" or b.get("all")):
            by_poet.setdefault(b["poet"], []).append(b)
    unknown = set()
    for poet, bs in by_poet.items():
        info = poets.setdefault(poet, {})
        info["sheet"] = Counter(b["sheet"] for b in bs).most_common(1)[0][0]
        if "aids" in info:
            continue
        cands = {a for b in bs for a in (b.get("aids") or [])}
        single = {b["aids"][0] for b in bs if len(b.get("aids") or []) == 1 and same_person(poet, b.get("an", ""))}
        info["_c"] = sorted(cands)
        info["aids"] = sorted(single) if single and single == cands else None
        if info["aids"] is None:
            unknown |= cands - single
            info["aids"] = sorted(single)
            info["_check"] = True
    if unknown:  # look up the artist names for co-author / translator IDs and keep only the poet's own
        names, ul = {}, sorted(unknown)
        for k in range(0, len(ul), 150):
            j = get("https://itunes.apple.com/lookup?country=us&id=" + ",".join(map(str, ul[k:k + 150]))) or {}
            for x in j.get("results", []):
                if x.get("wrapperType") == "artist":
                    names[x["artistId"]] = x.get("artistName", "")
        for poet, info in poets.items():
            if info.pop("_check", False):
                info["aids"] = sorted(set(info["aids"]) | {a for a in info["_c"] if same_person(poet, names.get(a, ""))})
    for info in poets.values():
        info.pop("_c", None)

    # 2. Every ebook by a slice of poets
    todo = sorted((p for p in poets if poets[p].get("aids")), key=lambda p: poets[p].get("done", ""))[:MAX_POETS]
    urls = [(p, a) for p in todo for a in poets[p]["aids"]]
    fetch = lambda pa: (pa, get(f"https://itunes.apple.com/lookup?country=us&id={pa[1]}&entity=ebook&limit=200"))
    added = 0
    with ThreadPoolExecutor(max_workers=3) as ex:
        for (poet, aid), j in ex.map(fetch, urls):
            if j is None:
                continue
            poets[poet]["done"] = today
            for x in j.get("results", []):
                if x.get("kind") != "ebook" or x.get("price") is None:
                    continue
                i = str(x["trackId"])
                if i in books or i in excluded:
                    continue
                p = float(x["price"])
                books[i] = {"poet": poet, "title": x.get("trackName", ""), "sheet": poets[poet]["sheet"], "tab": "Found",
                            "src": "found", "art": x.get("artworkUrl100", ""), "date": (x.get("releaseDate") or "")[:10],
                            "year": (x.get("releaseDate") or "")[:4], "aids": x.get("artistIds") or [aid],
                            "an": x.get("artistName", ""), "kind": kind_of(x),
                            "lg": guess_lang((x.get("trackName") or "") + " " + (x.get("description") or ""))}
                prices["books"][i] = [p, p, today]
                hist[i] = [[today, p]]
                added += 1
    print(f"Checked {len(todo)} poets, added {added} books.")
    save_all(books, prices, hist, poets, excluded)  # so a problem in the next step can't lose the new books

    # 3. Confirm language and publisher for found books; drop reprint outfits
    queue = [i for i, b in books.items() if b.get("src") == "found" and not b.get("pc")][:MAX_PAGES]
    done = fails = dropped = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        for i, (lang, pub) in zip(queue, ex.map(page_info, queue)):
            done += 1
            if not lang and not pub:
                fails += 1
                if done >= 60 and fails / done > 0.4:
                    print("Apple is refusing page requests; stopping for today.")
                    break
                continue
            b = books[i]
            b["pc"] = 1
            if lang:
                b["lang"] = lang
                b.pop("lg", None)
            if pub:
                b["pub"] = pub
            if likely_reprint(pub):
                excluded[i] = pub
                for d in (books, prices["books"], hist, prices.get("missing", {}),
                          prices.get("unsure", {}), prices.get("waiting", {})):
                    d.pop(i, None)
                dropped += 1
    print(f"Opened {done} book pages, dropped {dropped} reprints.")

    save_all(books, prices, hist, poets, excluded)


if __name__ == "__main__":
    main()
