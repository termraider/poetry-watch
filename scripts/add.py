#!/usr/bin/env python3
"""Adds books to the watchlist from Apple Books links (an "Add a book" issue, or the command line).

Usage: ADD_TEXT="<text with links>" ADD_ALL=1 python scripts/add.py
Any Apple Books link or bare ID (id1234567890) in the text is added with src "mine". With ADD_ALL=1,
discover.py will also add every other ebook by that author. Prints a Markdown summary to stdout.
"""
import os, re, sys, datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check import load, save, get, page_info, kind_of, guess_lang  # noqa: E402
from discover import same_person, load_opt  # noqa: E402


def main():
    text = os.environ.get("ADD_TEXT", "") + " " + " ".join(sys.argv[1:])
    want_all = os.environ.get("ADD_ALL", "") in ("1", "true", "yes")
    ids = list(dict.fromkeys(re.findall(r"(?:/id|\bid)(\d{6,12})", text)))
    if not ids:
        print("I couldn't find an Apple Books link in that. Paste a link like `https://books.apple.com/us/book/…/id123456789`.")
        return
    today = datetime.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    books, prices, hist = load("books.json"), load("prices.json"), load("history.json")
    poets, excluded = load_opt("poets.json", {}), load_opt("excluded.json", {})
    known = sorted({b["poet"] for b in books.values()}, key=len, reverse=True)
    j = get("https://itunes.apple.com/lookup?country=us&id=" + ",".join(ids)) or {}
    got = {str(x["trackId"]): x for x in j.get("results", []) if x.get("trackId")}
    lines = []
    for i in ids:
        x = got.get(i)
        if not x:
            lines.append(f"- `{i}`: not found on the US Apple Books store")
            continue
        if x.get("kind") != "ebook":
            lines.append(f"- {x.get('trackName', i)}: that's not an ebook, so it was skipped")
            continue
        an = x.get("artistName", "")
        poet = next((p for p in known if same_person(p, an.split(" & ")[0])), an.split(" & ")[0].strip())
        sheet = poets.get(poet, {}).get("sheet") or next((b["sheet"] for b in books.values() if b["poet"] == poet), "Added by me")
        excluded.pop(i, None)
        if i in books:
            books[i]["src"] = books[i].get("src") if books[i].get("src") != "found" else "mine"
            if want_all:
                books[i]["all"] = 1
            lines.append(f"- {poet}, *{x.get('trackName')}*: already on the watchlist" + (" (marked yours)" if books[i]["src"] == "mine" else ""))
            continue
        lang, pub = page_info(i)
        p = float(x.get("price") or 0)
        books[i] = {"poet": poet, "title": x.get("trackName", ""), "sheet": sheet, "tab": "Mine", "src": "mine",
                    "art": x.get("artworkUrl100", ""), "date": (x.get("releaseDate") or "")[:10],
                    "year": (x.get("releaseDate") or "")[:4], "aids": x.get("artistIds") or [x.get("artistId")],
                    "an": an, "kind": kind_of(x), "pc": 1}
        if want_all:
            books[i]["all"] = 1
            poets.setdefault(poet, {}).pop("aids", None)  # re-work out this author's artist IDs next discovery run
        if lang:
            books[i]["lang"] = lang
        else:
            books[i]["lg"] = guess_lang(x.get("trackName", "") + " " + (x.get("description") or ""))
        if pub:
            books[i]["pub"] = pub
        prices["books"][i] = [p, p, today]
        hist[i] = [[today, p]]
        lines.append(f"- {poet}, *{x.get('trackName')}*: added at ${p:.2f}" + (f" ({pub})" if pub else ""))
    save("books.json", books); save("prices.json", prices); save("history.json", hist)
    save("poets.json", poets); save("excluded.json", excluded)
    print("\n".join(lines) + ("\n\nI'll also add this author's other ebooks in the next daily run." if want_all else ""))


if __name__ == "__main__":
    main()
