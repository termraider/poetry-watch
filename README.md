# Poetry Watch

A daily price tracker for 4,000+ poetry ebooks on Apple Books, built the same way as splitsbot.com.

- `scripts/check.py` runs every morning from `.github/workflows/check.yml`. It asks Apple's public lookup API for every watched book, updates `data/`, and sends an ntfy push when English or Spanish editions drop below $2.99.
- `index.html` + `app.js` + `style.css` make up the site, served by GitHub Pages from `main`. It reads `data/*.json`, so a new check never needs a deploy, and looks up the books on screen at Apple to catch sales that ended since the last check.
- `scripts/discover.py` runs after each check and adds every other ebook Apple sells by the watched poets (about 150 poets a day), skipping public-domain reprint publishers (remembered in `data/excluded.json`).
- **Add a book:** open an issue with the *Add a book* template and paste Apple Books links. `.github/workflows/add-book.yml` adds them, replies and closes the issue (only for the repo owner's issues).
- To start a check by hand: **Actions → Daily price check → Run workflow** (set force = 1 to check again on the same day).

## Data
| file | contents |
|---|---|
| `data/books.json` | the watchlist: `{appleId: {poet, title, sheet, tab, art, lang, pub, year}}` |
| `data/prices.json` | `{checked, since, books: {appleId: [price, lowest, lowestDate]}, missing, unsure: {appleId: [low, high, since]}, waiting: {appleId: [price, since]}}` |
| `data/history.json` | price changes: `{appleId: [[date, price], …]}` |
| `data/drops.json` | `{history: [{date, drops: [[poet, title, was, now, sheet, appleId, lang, publisher], …]}]}` |

Apple's data centers sometimes give different prices for the same book. Each book is read from two of them. If they disagree, it goes in `unsure`: the site shows the higher price with a note, and nothing is announced. If only one data center answers, a new deal goes in `waiting` until it's seen again on another day. Tests: `python -m unittest discover tests`.

To add or remove books, edit `data/books.json` (the key is the Apple Books ID from the book's URL).

Secrets: `NTFY_TOPIC` (the ntfy.sh topic for phone pushes).
