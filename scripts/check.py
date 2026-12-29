#!/usr/bin/env python3
"""Daily Apple Books price check for the poetry watchlist.

Reads data/books.json (the watchlist), asks Apple's public lookup API for every
price, and updates data/prices.json, data/history.json and data/drops.json.
A "drop" is a book that goes below $2.99 after being at $2.99 or more (or never
priced before) in an English or Spanish edition. Drops get a phone push via
ntfy when the NTFY_TOPIC environment variable is set. Standard library only.

Apple answers from more than one data center, and for a few books they give different
prices for days at a time (one keeps an old sale price). So every book is read from two
data centers, and a price only counts when they agree. See read_prices() and settle().
"""
import json, os, re, sys, time, datetime, urllib.request, urllib.parse, html
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
THRESHOLD = 2.99
MAX_ROUNDS = 8  # most times a batch is asked for while waiting for a second data center to answer
SITE = os.environ.get("SITE_URL", "https://termraider.github.io/poetry-watch/")
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"}
REPRINT_HINTS = ["public domain", "cheapest books", "gaeditori", "guru's press", "l'aleph", "classic books library",
                 "digicat", "e-artnow", "musaicum", "good press", "bauer books", "anboco", "delphi classics",
                 "independently published", "createspace", "the history of", "word wise", "dreamscape media"]


def load(name):
    with open(os.path.join(DATA, name), encoding="utf-8") as f:
        return json.load(f)


def save(name, obj):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)


def get(url, tries=3, as_json=True, headers=None):
    """Fetches a URL. Pass a dict as headers to have it filled with the response headers (lowercase names)."""
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read().decode("utf-8", "replace")
                if headers is not None:
                    headers.update({k.lower(): v for k, v in r.headers.items()})
            return json.loads(body) if as_json else body
        except Exception as e:  # rate limits and blips: back off and retry
            err = e
            time.sleep(3 * (t + 1))
    print(f"  gave up on {url[:90]}…: {err}", file=sys.stderr)
    return None


def lookup(ids):
    """Returns {id: result} for a batch of up to 150 IDs."""
    j = get("https://itunes.apple.com/lookup?country=us&id=" + ",".join(ids))
    out = {}
    for x in (j or {}).get("results", []):
        if x.get("trackId") and x.get("price") is not None:
            out[str(x["trackId"])] = x
    return out


def lookup_center(ids):
    """Like lookup(), but skips Apple's 24-hour cache and also returns which data center answered."""
    headers = {}
    j = get("https://itunes.apple.com/lookup?country=us&id=" + ",".join(ids) + f"&_={time.time_ns()}", headers=headers)
    out = {str(x["trackId"]): x for x in (j or {}).get("results", []) if x.get("trackId") and x.get("price") is not None}
    return (headers.get("x-apple-application-site") or "unknown") if j else None, out


def read_prices(batches):
    """Reads every batch until two data centers have answered. Returns ({id: result}, {id: {center: price}})."""
    found, readings = {}, {}
    centers = [set() for _ in batches]
    for n in range(MAX_ROUNDS):
        todo = [k for k, c in enumerate(centers) if len(c) < 2]
        if not todo or (n >= 4 and len(set().union(*centers)) < 2):  # only one center is answering today
            break
        with ThreadPoolExecutor(max_workers=4) as ex:
            for k, (center, out) in zip(todo, ex.map(lookup_center, [batches[k] for k in todo])):
                if not center:
                    continue
                centers[k].add(center)
                found.update(out)
                for i, x in out.items():
                    readings.setdefault(i, {})[center] = float(x["price"])
    both = sum(len(c) >= 2 for c in centers)
    print(f"{both} of {len(batches)} batches were confirmed by two Apple data centers ({', '.join(sorted(set().union(*centers)))}).")
    return found, readings


def settle(i, seen, last, prices, today):
    """The price to trust for a book, or None when it isn't certain yet.

    seen is {center: price} and last is the last price that was trusted. Two dicts in prices.json keep
    track of the rest: unsure {id: [low, high, since]} for books whose data centers disagree, and
    waiting {id: [price, since]} for new deals that only one data center has shown.
    """
    unsure, waiting = prices.setdefault("unsure", {}), prices.setdefault("waiting", {})
    low, high = min(seen.values()), max(seen.values())
    if low != high:
        unsure[i] = [low, high, unsure[i][2] if i in unsure else today]
        waiting.pop(i, None)
        return None
    if len(seen) < 2:
        if i in unsure:  # one center can't settle a disagreement
            return None
        if low < THRESHOLD and (last is None or last >= THRESHOLD):
            held = waiting.get(i)
            if not held or held[0] != low:
                held = waiting[i] = [low, today]
            if held[1] == today:  # believed once it's still there on another day
                return None
    unsure.pop(i, None)
    waiting.pop(i, None)
    return low


def page_info(book_id):
    """Language and publisher from the Apple Books web page (cached in books.json)."""
    h = get(f"https://books.apple.com/us/book/id{book_id}", as_json=False) or ""
    lang = re.search(r'"inLanguage":"((?:[^"\\]|\\.)*)"', h)
    pub = re.search(r'"publisher":"((?:[^"\\]|\\.)*)"', h)
    dec = lambda m: html.unescape(json.loads('"' + m.group(1) + '"')) if m else ""
    return dec(lang), dec(pub)


POETRY_TITLE = re.compile(r"\b(poem|poems|poetry|poetic|verse|verses|sonnet|sonnets|haiku|elegies|elegy|odes|ballads?|lyrics|"
                          r"poemas?|poes[ií]as?|versos|sonetos|rimas|cantos?|canciones|coplas|"
                          r"gedichte|po[eè]mes?|po[eé]sies?|poesie|liriche|poesia)\b", re.I)


def kind_of(x):
    """"poetry" when Apple tags it Poetry or the title reads like poetry; otherwise "prose" (novels, letters, essays)."""
    if "Poetry" in (x.get("genres") or []) or POETRY_TITLE.search(x.get("trackName") or ""):
        return "poetry"
    return "prose"


STOP = {"en": "the and of to in is with that for this his her are was from by on as".split(),
        "es": "el la los las de del que y en una por con para su sus es se al lo como más".split(),
        "fr": "le les des et est une du dans pour qui sur pas au aux avec ce son".split(),
        "it": "il che di della delle per non una sono gli nel è anche dei alla".split(),
        "pt": "o os que não uma com do da dos das para em são mais seu sua".split(),
        "de": "der die und das ist mit von zu den nicht ein eine auf für sich dem".split()}


def guess_lang(text):
    """A quick language guess from the title and Apple's description, until the book page confirms it."""
    words = re.findall(r"[a-zà-ÿ]+", (text or "").lower())[:400]
    if len(words) < 6:
        return ""
    score = {k: sum(w in set(v) for w in words) for k, v in STOP.items()}
    best = max(score, key=score.get)
    return best if score[best] >= 3 else ""


def likely_reprint(pub):
    p = (pub or "").lower()
    return any(k in p for k in REPRINT_HINTS)


def main():
    today = datetime.datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    books, prices, hist, drops = load("books.json"), load("prices.json"), load("history.json"), load("drops.json")
    force = os.environ.get("FORCE") == "1"
    if prices.get("checked") == today and not force:
        print("Already checked today; nothing to do.")
        return

    ids = sorted(books, key=int)
    batches = [ids[i:i + 150] for i in range(0, len(ids), 150)]
    found, readings = read_prices(batches)
    print(f"Apple returned {len(found)} of {len(ids)} books.")
    if len(found) < len(ids) * 0.5:
        sys.exit("Too few results from Apple; not saving anything this run.")

    # Books Apple's US store didn't return are marked missing (with the first date), and cleared when they come back
    missing = prices.setdefault("missing", {})
    for i in ids:
        if i in found:
            missing.pop(i, None)
        else:
            missing.setdefault(i, today)
    print(f"{len(missing)} books not on the US store right now.")

    candidates = []
    for i, x in found.items():
        m = books[i]
        art = x.get("artworkUrl100")
        if art and m.get("art") != art:
            m["art"] = art
        if x.get("releaseDate") and not m.get("date"):
            m["date"] = x["releaseDate"][:10]
            m["year"] = x["releaseDate"][:4]
        if x.get("artistIds") and not m.get("aids"):
            m["aids"] = x["artistIds"]
            m["an"] = x.get("artistName", "")
        if "kind" not in m:
            m["kind"] = "poetry" if m.get("src") != "found" else kind_of(x)
        if not m.get("lang") and not m.get("lg"):
            m["lg"] = guess_lang(m.get("title", "") + " " + (x.get("description") or ""))
        old = prices["books"].get(i)
        h = hist.setdefault(i, [])
        last = h[-1][1] if h else None
        new = settle(i, readings[i], last, prices, today)
        if new is None:  # not certain: show the higher price if they disagree, and leave the history and drops alone
            if i in prices["unsure"]:
                high = prices["unsure"][i][1]
                prices["books"][i] = [high] + (old[1:] if old else [high, today])
            continue
        if new < THRESHOLD and (last is None or last >= THRESHOLD):
            candidates.append(i)
        if old is None:
            prices["books"][i] = [new, new, today]
        else:
            old[0] = new
            if old[1] is None or new < old[1]:
                old[1], old[2] = new, today
        if last != new:
            h.append([today, new])
    print(f"{len(prices['unsure'])} books have two prices at Apple, {len(prices['waiting'])} deals are waiting for a second look.")

    # Language and publisher for candidates (fetched once per book, then cached)
    need = [i for i in candidates if not books[i].get("lang")]
    with ThreadPoolExecutor(max_workers=6) as ex:
        for i, (lang, pub) in zip(need, ex.map(page_info, need)):
            if lang:
                books[i]["lang"] = lang
            if pub:
                books[i]["pub"] = pub

    todays = []
    for i in candidates:
        m = books[i]
        lang = (m.get("lang") or "").lower()
        if lang and not (lang.startswith("en") or lang.startswith("es")):
            continue
        if m.get("src") == "found" and likely_reprint(m.get("pub")):
            continue
        prev = [p for d, p in hist.get(i, [])[:-1]]
        was = prev[-1] if prev else None
        todays.append([m["poet"], m["title"], was, prices["books"][i][0], m["sheet"], i, m.get("lang", ""), m.get("pub", "")])
    todays.sort(key=lambda r: (r[4], r[0], r[1]))

    # A second run on the same day (force) keeps the drops already found today and adds any new ones
    earlier = next((d["drops"] for d in drops["history"] if d["date"] == today), [])
    seen = {r[5] for r in earlier}
    todays = earlier + [r for r in todays if r[5] not in seen]
    todays.sort(key=lambda r: (r[4], r[0], r[1]))
    drops["history"] = [d for d in drops["history"] if d["date"] != today] + [{"date": today, "drops": todays}]
    prices["checked"] = today
    save("books.json", books); save("prices.json", prices); save("history.json", hist); save("drops.json", drops)
    write_feed(drops, books)
    print(f"{len(candidates)} candidates, {len(todays)} English/Spanish drops.")
    notify(todays, prices, today)


def write_feed(drops, books):
    items = []
    for day in sorted(drops["history"], key=lambda d: d["date"], reverse=True)[:30]:
        for r in day["drops"]:
            poet, title, was, now, sheet, i = r[:6]
            pub = r[7] if len(r) > 7 else ""
            esc = lambda s: html.escape(str(s or ""))
            desc = f"${now:.2f}" + (f" (was ${was:.2f})" if was else "") + f" · {sheet}" + (f" · {pub}" if pub else "")
            items.append(f"<item><title>{esc(poet)} — {esc(title)}: ${now:.2f}</title>"
                         f"<link>https://books.apple.com/us/book/id{i}</link><guid isPermaLink=\"false\">{i}-{day['date']}</guid>"
                         f"<pubDate>{datetime.datetime.fromisoformat(day['date']).strftime('%a, %d %b %Y 12:00:00 -0500')}</pubDate>"
                         f"<description>{esc(desc)}</description></item>")
    xml = ('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Poetry Watch drops</title>'
           f"<link>{SITE}</link><description>Poetry ebooks on Apple Books that just dropped below $2.99.</description>"
           + "".join(items) + "</channel></rss>")
    with open(os.path.join(ROOT, "feed.xml"), "w", encoding="utf-8") as f:
        f.write(xml)


def notify(todays, prices, today):
    topic = os.environ.get("NTFY_TOPIC")
    try:  # books in data/library.json are already owned, so they're left out of the push
        lib = load("library.json")
        lib = {str(i) for i in (lib if isinstance(lib, list) else lib.keys())}
    except (OSError, ValueError):
        lib = set()
    todays = [r for r in todays if r[5] not in lib]
    if not topic or not todays:
        return
    lines = []
    for r in todays[:25]:
        atl = prices["books"][r[5]][1]
        tag = " · ATL" if r[3] <= atl else ""
        rep = " · reprint?" if likely_reprint(r[7] if len(r) > 7 else "") else ""
        lines.append(f"{r[0]} — {r[1]}: ${r[3]:.2f}{tag}{rep}")
    if len(todays) > 25:
        lines.append(f"…and {len(todays) - 25} more on the site")
    title = f"{len(todays)} poetry {'drop' if len(todays) == 1 else 'drops'} below $2.99"
    req = urllib.request.Request("https://ntfy.sh/" + urllib.parse.quote(topic), data="\n".join(lines).encode(),
                                 headers={"Title": title, "Click": SITE + "#/day/" + today, "Tags": "books"})
    try:
        urllib.request.urlopen(req, timeout=20)
        print("Sent ntfy push.")
    except Exception as e:
        print("ntfy push failed:", e, file=sys.stderr)


if __name__ == "__main__":
    main()
