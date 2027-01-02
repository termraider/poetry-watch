// Poetry Watch — a static, hash-routed site that reads the JSON the daily GitHub job commits.
const $ = s => document.querySelector(s);
const app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money = v => v == null ? "—" : +v === 0 ? "Free" : "$" + Number(v).toFixed(2);
const fmtDate = d => new Date(d + "T12:00:00").toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric"});
const longDate = d => new Date(d + "T12:00:00").toLocaleDateString("en-US", {weekday:"long", month:"long", day:"numeric"});
const SHEETS = ["Living poets", "Died 1990–2026", "Died 1950–1989", "Died 1900–1949"];
const REPRINT = ["public domain","cheapest books","gaeditori","guru's press","l'aleph","classic books library","digicat","e-artnow","musaicum","good press","bauer books","anboco","delphi classics","independently published","createspace"];
const isReprint = pub => { const p = (pub || "").toLowerCase(); return p && REPRINT.some(k => p.includes(k)); };
const LANGS = {en:"English", es:"Spanish", fr:"French", it:"Italian", pt:"Portuguese", de:"German", pl:"Polish", nl:"Dutch", ru:"Russian", sv:"Swedish", da:"Danish", ca:"Catalan", tr:"Turkish", el:"Greek", ja:"Japanese", zh:"Chinese", ko:"Korean", ar:"Arabic", he:"Hebrew", cs:"Czech", hu:"Hungarian", ro:"Romanian", fi:"Finnish", no:"Norwegian", nb:"Norwegian"};
const LANG = l => !l ? "" : LANGS[l.toLowerCase().slice(0, 2)] || l;
const langOf = b => (b.lang || b.lg || "").toLowerCase().slice(0, 2);   // "lg" is a guess until the book page confirms it
const ADD_URL = "https://github.com/termraider/poetry-watch/issues/new?template=add-book.yml";
const apple = id => `https://books.apple.com/us/book/id${id}`;
const art = (url, size) => url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${size}x${size}bb.jpg`) : "";

let MISSING = {}; const gone = id => !!MISSING[id];
let UNSURE = {}; const unsure = id => gone(id) ? null : UNSURE[id]; // [low, high, since]: Apple's servers disagree on the price
const cur = id => gone(id) ? null : (P[id] || [])[0] ?? null;
const sortP = id => cur(id) ?? 999;
let B = {}, P = {}, D = [], H = null, checked = "", since = "";

// ---------- live prices ----------
// The daily check can be a day old, and sales often end overnight. So the books on screen are looked up at Apple
// again, and a price that has gone up replaces the saved one. A lower price is left for the daily check, which
// compares two of Apple's data centers, because a single answer can be an old sale price.
const LIVE = new Set();
let liveTimer;
function checkLive() { clearTimeout(liveTimer); liveTimer = setTimeout(runLive, 500); }
async function runLive() {
  const ids = [...new Set([...document.querySelectorAll("#app [data-own]")].map(el => el.dataset.own))].filter(id => P[id] && !LIVE.has(id));
  if (!ids.length) return;
  ids.forEach(id => LIVE.add(id));
  let changed = false;
  for (let k = 0; k < ids.length; k += 100) {
    const part = ids.slice(k, k + 100);
    try {
      const j = await fetch(`https://itunes.apple.com/lookup?country=us&id=${part.join(",")}&_=${Date.now()}`, {cache:"no-store"}).then(r => r.json());
      for (const x of j.results) if (P[x.trackId] && !unsure(x.trackId) && x.price > P[x.trackId][0]) { P[x.trackId][0] = x.price; changed = true; }
    } catch { part.forEach(id => LIVE.delete(id)); break; } // offline or refused: keep the saved prices
  }
  if (changed) location.hash.startsWith("#/browse") || location.hash.startsWith("#/poet/") ? renderBrowse() : route(true);
}

// ---------- my library ----------
// Books you own. Saved in this browser (pw_lib: {appleId: "YYYY-MM-DD" | 0 for removed}) on top of the
// optional data/library.json in the repo, which also keeps owned books out of the phone alerts.
let REPO_LIB = {}, LIB = {};
const store = {get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
               set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }};
LIB = store.get("pw_lib", {});
const owned = id => LIB[id] === 0 ? false : !!(LIB[id] || REPO_LIB[id]);
const ownedIds = () => Object.keys(B).filter(owned);
function toggleOwn(id) {
  if (owned(id)) LIB[id] = 0; else LIB[id] = new Date().toISOString().slice(0, 10);
  store.set("pw_lib", LIB);
  document.querySelectorAll(`[data-own="${id}"]`).forEach(paintOwn);
  const n = $("#libcount"); if (n) n.textContent = ownedIds().length || "";
}
function paintOwn(el) {
  const on = owned(el.dataset.own);
  el.classList.toggle("on", on);
  el.setAttribute("aria-pressed", on);
  el.innerHTML = el.classList.contains("wide") ? (on ? "✓ In my library" : "+ Add to my library") : (on ? "✓" : "+");
  el.setAttribute("aria-label", on ? "In my library" : "Add to my library");
  el.title = on ? "In your library. Click to remove." : "Mark as in your library";
  const c = el.closest(".card"); if (c) c.classList.toggle("owned", on);
}
const ownBtn = (id, wide) => `<button class="own${wide ? "  wide" : " ico"}${owned(id) ? " on" : ""}" data-own="${id}" aria-pressed="${owned(id)}" aria-label="${owned(id) ? "In my library" : "Add to my library"}" title="${owned(id) ? "In your library. Click to remove." : "Mark as in your library"}">${wide ? (owned(id) ? "✓ In my library" : "+ Add to my library") : (owned(id) ? "✓" : "+")}</button>`;
// Opens the book straight in the Books app (where it shows whether you already bought it)
const BOOK_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5C4.5 4 8 4 12 6c4-2 7.5-2 10-.5V19c-2.5-1.5-6-1.5-10 .5-4-2-7.5-2-10-.5z"/><path d="M12 6v13.5"/></svg>`;
const openBtn = id => `<button class="opn ico" data-open="${id}" aria-label="Open in Apple Books" title="Open in Apple Books">${BOOK_ICON}</button>`;
const booksApp = id => `itms-books://books.apple.com/us/book/id${id}`;
// Not interested: hidden everywhere unless you choose to show them (pw_nope: {appleId: 1})
let NOPE = store.get("pw_nope", {});
const nope = id => !!NOPE[id];
function toggleNope(id) {
  if (nope(id)) delete NOPE[id]; else NOPE[id] = 1;
  store.set("pw_nope", NOPE);
  document.querySelectorAll(`[data-nope="${id}"]`).forEach(el => {
    el.classList.toggle("on", nope(id));
    el.textContent = el.classList.contains("wide") ? (nope(id) ? "✕ Not interested (undo)" : "✕ Not interested") : (nope(id) ? "Undo" : "✕");
    el.title = nope(id) ? "Show this book again" : "Not interested: hide this book";
    const row = el.closest(".card, tr"); if (row && !state.nope && !el.classList.contains("wide")) row.classList.toggle("dismissed", nope(id));
  });
}
const nopeBtn = (id, wide) => `<button aria-label="Not interested" class="nope${wide ? " wide" : " ico"}${nope(id) ? " on" : ""}" data-nope="${id}" title="${nope(id) ? "Show this book again" : "Not interested: hide this book"}">${wide ? (nope(id) ? "✕ Not interested (undo)" : "✕ Not interested") : (nope(id) ? "Undo" : "✕")}</button>`;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-own]");
  if (b) { e.preventDefault(); e.stopPropagation(); toggleOwn(b.dataset.own); return; }
  const o = e.target.closest("[data-open]");
  if (o) { e.preventDefault(); e.stopPropagation(); location.href = /Mac|iPhone|iPad/.test(navigator.userAgent) ? booksApp(o.dataset.open) : apple(o.dataset.open); return; }
  const n = e.target.closest("[data-nope]");
  if (n) { e.preventDefault(); e.stopPropagation(); toggleNope(n.dataset.nope); }
}, true);

function cover(id, big) {
  const b = B[id] || {};
  return b.art ? `<img class="cover" loading="lazy" alt="" src="${esc(art(b.art, big ? 400 : 200))}">`
               : `<div class="ph">${esc(b.title || "")}</div>`;
}
function tags(id, extra = {}) {
  const b = B[id] || {}, p = P[id];
  const t = [];
  if (extra.ownTag && owned(id)) t.push(`<span class="tag mine">In my library</span>`);
  if (gone(id)) t.push(`<span class="tag rep" title="Apple's store didn't return this book in the last check">Not on Apple Books</span>`);
  else if (unsure(id)) t.push(`<span class="tag rep" title="Apple's own servers disagree on this price, so check it in Apple Books">${money(unsure(id)[0])} or ${money(unsure(id)[1])}</span>`);
  else if (extra.deal) t.push(`<span class="tag rep">${extra.deal} deal is over</span>`);
  else if (p && p[0] > 0 && p[0] < 2.99 && p[0] <= p[1]) t.push(`<span class="tag atl">Lowest ever</span>`);
  if (b.src === "mine") t.push(`<span class="tag mine">Added by you</span>`);
  const lc = langOf(b), L = LANG(lc), guess = !b.lang && b.lg ? " (guess)" : "";
  if (lc === "es") t.push(`<span class="tag es" title="Spanish${guess}">Spanish</span>`);
  else if (L && lc !== "en") t.push(`<span class="tag" title="${esc(L + guess)}">${esc(L)}</span>`);
  if (b.kind === "prose") t.push(`<span class="tag">Prose</span>`);
  if (b.tab === "Reprint") t.push(`<span class="tag">Reprint list</span>`);
  if (isReprint(b.pub)) t.push(`<span class="tag rep" title="Publisher looks like a public-domain reprint outfit">Likely unofficial</span>`);
  if (extra.sheet) t.push(`<span class="tag">${esc(b.sheet)}</span>`);
  return t.length ? `<div class="tags">${t.join("")}</div>` : "";
}
function card(id, was, now) {
  const b = B[id] || {poet:"", title:""};
  const deal = now, over = deal != null && !unsure(id) && cur(id) >= 2.99;
  if (over) was = null;
  now = over ? cur(id) : now ?? cur(id);
  return `<a class="card${owned(id) ? " owned" : ""}" href="#/book/${id}">${cover(id)}<div><span class="btns">${nopeBtn(id)}${openBtn(id)}${ownBtn(id)}</span>
    <div class="poet">${esc(b.poet)}</div><div class="title">${esc(b.title)}</div>
    <div class="price">${was != null ? `<span class="was mono">${money(was)}</span>` : ""}<span class="now mono">${money(now)}</span></div>
    ${tags(id, {sheet:1, deal:over ? money(deal) : ""})}${b.pub ? `<div class="poet" style="margin-top:4px">${esc(b.pub)}</div>` : ""}</div></a>`;
}

// ---------- pages ----------
function pageDrops() {
  const days = [...D].sort((a, b) => b.date.localeCompare(a.date));
  const latest = days.find(d => d.drops.length);
  const live = Object.keys(P).filter(id => cur(id) != null).map(id => P[id]);
  const under = live.filter(p => p[0] < 2.99).length;
  const atl = live.filter(p => p[0] < 2.99 && p[0] <= p[1]).length;
  const today = days[0];
  let html = `<div class="hero"><h1>Poetry ebooks that just got cheap.</h1>
    <p>Every morning Poetry Watch checks ${Object.keys(B).length.toLocaleString()} ebooks by ${new Set(Object.values(B).map(b => b.poet)).size.toLocaleString()} poets on Apple Books and lists the English and Spanish editions that dropped below $2.99.</p>
    <div class="stats">
      <div class="stat"><b>${today ? today.drops.length : 0}</b><span>new drops ${today && today.date === checked ? "today" : "on " + fmtDate(today?.date || checked)}</span></div>
      <div class="stat"><b>${under.toLocaleString()}</b><span>books under $2.99 now</span></div>
      <div class="stat"><b>${atl.toLocaleString()}</b><span>of those at their lowest price</span></div>
      <div class="stat"><b>${Object.keys(B).length.toLocaleString()}</b><span>books watched</span></div>
    </div></div>`;
  if (today && today.drops.length) html += daySection(today, true);
  else if (today) html += `<section><h2>${longDate(today.date)}</h2><div class="empty">No new drops in today's check.${latest ? ` The last drops were on <a href="#/day/${latest.date}">${longDate(latest.date)}</a>.` : ""}</div></section>`;
  const rest = days.slice(1);
  if (rest.length) html += `<section><h2>Earlier checks</h2><div class="daylist">${rest.map(d =>
    `<a href="#/day/${d.date}"><span>${longDate(d.date)}, ${d.date.slice(0,4)}</span><span class="muted mono">${d.drops.length ? d.drops.length + (d.drops.length === 1 ? " drop" : " drops") : "no drops"}</span></a>`).join("")}</div></section>`;
  app.innerHTML = html; wireHide();
}
function daySection(day, isTop) {
  const groups = {};
  const hide = store.get("pw_hide_owned", true);
  const mine = day.drops.filter(r => owned(r[5])).length;
  day.drops.filter(r => !(hide && owned(r[5])) && !nope(r[5])).forEach(r => (groups[r[4]] = groups[r[4]] || []).push(r));
  const order = SHEETS.filter(s => groups[s]).concat(Object.keys(groups).filter(s => !SHEETS.includes(s)));
  return `<section><div class="daytitle"><h2 style="margin:0">${isTop ? "Today's drops" : longDate(day.date)}</h2><span class="mono">${fmtDate(day.date)} · ${day.drops.length} ${day.drops.length === 1 ? "book" : "books"}</span>${mine ? `<button class="link" id="hideowned">${hide ? `Show ${mine} I own` : `Hide ${mine} I own`}</button>` : ""}</div>
    ${!Object.keys(groups).length ? `<div class="empty">You own every book that dropped that day.</div>` : ""}
    ${order.map(s => `<h3 style="font-size:1.05rem;margin:18px 0 10px" class="muted">${esc(s)}</h3><div class="grid">${groups[s].map(r => card(r[5], r[2], r[3])).join("")}</div>`).join("")}</section>`;
}
function pageDay(date) {
  const day = D.find(d => d.date === date);
  if (!day) return app.innerHTML = `<p class="pad muted">No check on ${esc(date)}. <a href="#/">Back to drops</a></p>`;
  const days = [...D].sort((a, b) => a.date.localeCompare(b.date));
  const i = days.findIndex(d => d.date === date), prev = days[i - 1], next = days[i + 1];
  const shortDay = d => new Date(d.date + "T12:00:00").toLocaleDateString("en-US", {weekday:"short", month:"short", day:"numeric"});
  const count = d => d.drops.length ? `${d.drops.length} ${d.drops.length === 1 ? "drop" : "drops"}` : "no drops";
  const pager = `<nav class="pager" aria-label="Other days">
    ${prev ? `<a href="#/day/${prev.date}" rel="prev">← ${shortDay(prev)} <span class="muted">· ${count(prev)}</span></a>` : `<span></span>`}
    <a href="#/" class="muted">All drops</a>
    ${next ? `<a href="#/day/${next.date}" rel="next">${shortDay(next)} <span class="muted">· ${count(next)}</span> →</a>` : `<span></span>`}</nav>`;
  app.innerHTML = pager +
    (day.drops.length ? daySection(day, false) : `<section><h2>${longDate(day.date)}</h2><div class="empty">No new drops that day.</div></section>`) +
    (day.drops.length > 8 ? pager : "");
  wireHide();
}

function wireHide() {
  const b = $("#hideowned");
  if (b) b.onclick = () => { store.set("pw_hide_owned", !store.get("pw_hide_owned", true)); route(true); };
}

const state = {q:"", poet:"", lib:"", sheet:"", max:"paid", lang:"", kind:"", src:"", nope:false, sort:"price", n:60};
const opts = (id, label, list) => `<select id="${id}" aria-label="${label}">${list.map(([v, l]) => `<option value="${v}" ${v === String(state[id]) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
function pageBrowse(params) {
  Object.assign(state, params);
  const poetMode = !!state.poet;
  const n = poetMode ? Object.values(B).filter(b => b.poet === state.poet).length : Object.keys(B).length;
  if (poetMode && !Object.values(B).some(b => b.poet === state.poet)) return app.innerHTML = `<p class="pad muted">No books for ${esc(state.poet)}. <a href="#/poets">All poets</a></p>`;
  app.innerHTML = (poetMode ? `<p style="margin-top:24px"><a href="#/poets">← All poets</a></p><div class="hero" style="padding-top:8px"><h1>${esc(state.poet)}</h1><p>${esc(Object.values(B).find(b => b.poet === state.poet).sheet)} · ${n.toLocaleString()} ${n === 1 ? "ebook" : "ebooks"} on Apple Books</p></div>`
    : `<div class="hero"><h1>Browse</h1><p>All ${n.toLocaleString()} watched ebooks with today's Apple Books price and the lowest price seen. Not finding one? <a href="${ADD_URL}" target="_blank" rel="noopener">Add a book</a>.</p></div>`) + `
  <div class="controls">
    <input id="q" type="search" placeholder="${poetMode ? "Search " + esc(state.poet) + "'s books" : "Search poet or title"}" aria-label="Search" value="${esc(state.q)}">
    ${poetMode ? "" : opts("sheet", "Sheet", [["", "All poets"], ...SHEETS.map(x => [x, x]), ["Added by me", "Added by me"]])}
    ${opts("max", "Price", [["", "Any price"], ["paid", "$0.99–$2.98 (not free)"], ["0.99", "$0.99 or less"], ["2.99", "Under $2.99"], ["4.99", "$4.99 or less"], ["atl", "At lowest ever"]])}
    ${opts("lang", "Language", [["", "Any language"], ["en", "English"], ["es", "Spanish"], ["enes", "English or Spanish"], ["other", "Other languages"]])}
    ${opts("kind", "Type", [["", "Poetry and prose"], ["poetry", "Poetry"], ["prose", "Novels and prose"]])}
    ${opts("src", "Source", [["", "All sources"], ["list", "On my sheets"], ["found", "Found by Poetry Watch"], ["mine", "Added by me"]])}
    ${opts("lib", "Library", [["", "Owned or not"], ["not", "Not in my library"], ["mine", "In my library"]])}
    ${opts("sort", "Sort", [["price", "Cheapest first"], ["new", "Newest first"], ["old", "Oldest first"], ["title", "Title A–Z"], ...(poetMode ? [] : [["poet", "Poet A–Z"]])])}
    <label class="check"><input type="checkbox" id="nope" ${state.nope ? "checked" : ""}> Show not interested</label>
  </div><div id="results"></div>`;
  ["q", "sheet", "max", "lang", "kind", "src", "lib", "sort", "nope"].forEach(k => { const el = $("#" + k); if (el) el.addEventListener("input", e => { state[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; state.n = 60; renderBrowse(); }); });
  renderBrowse();
}
function renderBrowse() {
  const q = state.q.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const words = q.split(/\s+/).filter(Boolean);
  let list = Object.keys(B).filter(id => {
    const b = B[id], p = P[id];
    if (state.poet && b.poet !== state.poet) return false;
    if (!state.nope && nope(id)) return false;
    if (state.sheet && b.sheet !== state.sheet) return false;
    if (state.kind && (b.kind || "poetry") !== state.kind) return false;
    if (state.src && (b.src || "list") !== state.src) return false;
    if (state.lang) { const l = langOf(b); if (state.lang === "enes" ? !(l === "en" || l === "es") : state.lang === "other" ? (!l || l === "en" || l === "es") : l !== state.lang) return false; }
    if (state.lib && (state.lib === "mine") !== owned(id)) return false;
    if (state.max) { if (!p || cur(id) == null) return false; if (state.max === "atl" ? !(p[0] <= p[1]) : state.max === "paid" ? !(p[0] > 0 && p[0] < 2.99) : (state.max === "2.99" ? p[0] >= 2.99 : p[0] > +state.max)) return false; }
    if (!words.length) return true;
    const hay = (b.poet + " " + b.title + " " + (b.pub || "")).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return words.every(w => hay.includes(w));
  });
  const d = id => B[id].date || (B[id].year ? B[id].year + "-01-01" : "");
  const cmp = {price:(a,b) => (sortP(a) - sortP(b)) || B[a].poet.localeCompare(B[b].poet),
               new:(a,b) => d(b).localeCompare(d(a)) || B[a].title.localeCompare(B[b].title),
               old:(a,b) => (d(a) || "9999").localeCompare(d(b) || "9999") || B[a].title.localeCompare(B[b].title),
               poet:(a,b) => B[a].poet.localeCompare(B[b].poet) || B[a].title.localeCompare(B[b].title),
               title:(a,b) => B[a].title.replace(/^(the|a|an|el|la|los|las) /i, "").localeCompare(B[b].title.replace(/^(the|a|an|el|la|los|las) /i, ""))}[state.sort];
  list.sort(cmp);
  const shown = list.slice(0, state.n);
  $("#results").innerHTML = (shown.length ? `<div class="tablebox"><table><thead><tr>${state.poet ? "" : "<th>Poet</th>"}<th>Title</th><th>Year</th><th class="num">Price</th><th class="num">Lowest</th><th></th></tr></thead><tbody>${shown.map(id => {
      const b = B[id], p = P[id] || [];
      return `<tr class="${nope(id) ? "isnope" : ""}">${state.poet ? "" : `<td><a href="#/poet/${encodeURIComponent(b.poet)}" style="color:inherit">${esc(b.poet)}</a></td>`}<td><a href="#/book/${id}">${esc(b.title)}</a>${tags(id)}</td><td class="mono muted">${esc(b.year || "")}</td><td class="num mono">${gone(id) ? "—" : money(p[0])}</td><td class="num mono">${money(p[1])}</td><td class="btncell">${nopeBtn(id)}${openBtn(id)}${ownBtn(id)}</td></tr>`;
    }).join("")}</tbody></table></div>` : `<div class="empty">No books match. <a href="${ADD_URL}" target="_blank" rel="noopener">Add one from an Apple Books link</a>.</div>`) +
    `<p class="muted" style="font-size:.9rem">${list.length.toLocaleString()} ${list.length === 1 ? "book" : "books"}${list.length > shown.length ? `, showing ${shown.length}` : ""}</p>` +
    (list.length > shown.length ? `<div class="more"><button id="more">Show more</button></div>` : "");
  checkLive();
  const m = $("#more"); if (m) m.onclick = () => { state.n += 120; renderBrowse(); };
}

function pagePoets() {
  const by = {};
  for (const [id, b] of Object.entries(B)) { const x = by[b.poet] = by[b.poet] || {n:0, low:null, sheet:b.sheet}; x.n++; const p = cur(id); if (p != null && (x.low == null || p < x.low)) x.low = p; }
  const names = Object.keys(by).sort((a, b) => a.split(" ").pop().localeCompare(b.split(" ").pop()) || a.localeCompare(b));
  app.innerHTML = `<div class="hero"><h1>Poets</h1><p>${names.length.toLocaleString()} poets, from living writers to those who died in the early 1900s. The number is the cheapest watched ebook right now.</p></div>
  ${[...SHEETS, "Added by me"].map(s => { const ns = names.filter(n => by[n].sheet === s); return ns.length ? `<section><h2>${s}</h2><div class="poets">${ns.map(n => `<a href="#/poet/${encodeURIComponent(n)}"><span>${esc(n)} <span class="muted">(${by[n].n})</span></span><span class="n mono ${by[n].low < 2.99 ? "now" : "muted"}" style="font-size:.9rem">${money(by[n].low)}</span></a>`).join("")}</div></section>` : ""; }).join("")}`;
}
function pagePoet(name) { pageBrowse({poet: name, q: "", sheet: "", max: "", src: "", sort: "price"}); }

async function pageBook(id) {
  const b = B[id];
  if (!b) return app.innerHTML = `<p class="pad muted">That book isn't on the watchlist. <a href="#/browse">Browse</a></p>`;
  const p = P[id] || [];
  app.innerHTML = `<div class="book big">${cover(id, true)}<div>
    <a href="#/poet/${encodeURIComponent(b.poet)}">${esc(b.poet)}</a>
    <h1 style="margin-top:4px">${esc(b.title)}</h1>
    ${gone(id) ? `<div class="empty" style="margin-top:12px">Apple's US store stopped listing this edition on ${fmtDate(MISSING[id])}, so it may have been removed or replaced. Poetry Watch keeps checking in case it comes back. Its last price was ${money(p[0])}.</div>` : `<div class="price" style="margin-top:12px"><span class="now mono" style="font-size:1.6rem">${money(p[0])}</span>${p[0] != null && p[0] <= p[1] ? "" : `<span class="muted">lowest seen ${money(p[1])}${p[2] ? " on " + fmtDate(p[2]) : ""}</span>`}</div>${unsure(id) ? `<div class="empty" style="margin-top:12px">Apple is giving two prices for this book, ${money(unsure(id)[0])} and ${money(unsure(id)[1])}, since ${fmtDate(unsure(id)[2])}. The lower one may be a sale that has ended, so check it in Apple Books before you buy.</div>` : ""}`}
    ${tags(id, {ownTag:1})}
    <dl><dt>Sheet</dt><dd>${esc(b.sheet)}${b.tab === "Reprint" ? " · reprint list" : ""}${b.src === "found" ? " · found by Poetry Watch" : b.src === "mine" ? " · added by you" : ""}</dd><dt>Type</dt><dd>${b.kind === "prose" ? "Novel or prose" : "Poetry"}</dd>${b.pub ? `<dt>Publisher</dt><dd>${esc(b.pub)}</dd>` : ""}${langOf(b) ? `<dt>Language</dt><dd>${esc(LANG(langOf(b)))}${!b.lang ? ' <span class="muted">(best guess)</span>' : ""}</dd>` : ""}${b.year ? `<dt>Released</dt><dd>${esc(b.year)}</dd>` : ""}<dt>Checked</dt><dd>${fmtDate(checked)}</dd></dl>
    <a href="${apple(id)}" target="_blank" rel="noopener"><button class="primary">Open in Apple Books</button></a> <button data-open="${id}" class="own wide">${BOOK_ICON} Books app</button> ${ownBtn(id, true)} ${nopeBtn(id, true)}
  </div></div><section><h2>Price history</h2><div class="chart" id="chart"><p class="muted">Loading history…</p></div></section>`;
  if (!H) H = await fetch("data/history.json").then(r => r.json()).catch(() => ({}));
  const el = $("#chart"); if (el) el.innerHTML = chart(H[id] || [], p[0]);
}
function chart(pts, now) {
  if (!pts.length) return `<p class="muted">No history yet.</p>`;
  const end = checked > pts[pts.length - 1][0] ? checked : pts[pts.length - 1][0];
  const series = [...pts, [end, now ?? pts[pts.length - 1][1]]];
  const t = d => new Date(d + "T12:00:00").getTime();
  const t0 = t(series[0][0]), t1 = Math.max(t(end), t0 + 864e5 * 7);
  const max = Math.max(...series.map(s => s[1]), 2.99) * 1.15;
  const W = 720, Ht = 220, L = 46, R = 14, T = 12, Bm = 28;
  const x = d => L + (t(d) - t0) / (t1 - t0) * (W - L - R), y = v => T + (1 - v / max) * (Ht - T - Bm);
  let path = `M${x(series[0][0])},${y(series[0][1])}`;
  for (let i = 1; i < series.length; i++) path += `H${x(series[i][0])}V${y(series[i][1])}`;
  const top = Math.ceil(max / 1.15);
  const ticks = [0, 2.99].concat(top > 3.5 ? [top] : []);
  return `<svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Price history">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" ${v === 2.99 ? 'stroke-dasharray="4 4"' : ""}/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)" font-family="IBM Plex Mono,monospace">$${v.toFixed(2)}</text>`).join("")}
    <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map(s => `<circle cx="${x(s[0])}" cy="${y(s[1])}" r="3.5" fill="var(--accent)"><title>${fmtDate(s[0])}: ${money(s[1])}</title></circle>`).join("")}
    <text x="${L}" y="${Ht - 8}" font-size="11" fill="var(--muted)">${fmtDate(series[0][0])}</text>
    <text x="${W - R}" y="${Ht - 8}" font-size="11" fill="var(--muted)" text-anchor="end">${fmtDate(end)}</text></svg>
    <p class="muted" style="font-size:.85rem;margin:6px 0 0">Each dot is a price change Poetry Watch saw. The dashed line is $2.99.</p>`;
}

function pageLibrary() {
  const ids = ownedIds().sort((a, b) => B[a].poet.localeCompare(B[b].poet) || B[a].title.localeCompare(B[b].title));
  const local = Object.keys(LIB).filter(id => LIB[id] && !REPO_LIB[id]).length;
  app.innerHTML = `<div class="hero"><h1>My library</h1>
    <p>${ids.length ? `${ids.length} ${ids.length === 1 ? "book" : "books"} you own.` : "Nothing here yet."} Tap <b>+ Own</b> on any book to add it. Books you own are hidden from the drops list (you can show them again there).</p>
    <div class="controls">
      <a href="${ADD_URL}" target="_blank" rel="noopener"><button class="primary">+ Add a book from Apple Books</button></a>
      <button id="exp">Download library.json</button>
      <label class="btnlike">Import library.json<input id="imp" type="file" accept="application/json,.json" hidden></label>
    </div>
    <p class="muted" style="font-size:.9rem">Your library is saved in this browser${local ? ` (${local} ${local === 1 ? "book isn't" : "books aren't"} in the repo yet)` : ""}. To keep owned books out of your phone alerts and see them on every device, download <code>library.json</code> and put it in the repo's <code>data</code> folder. Import moves a library between browsers.</p></div>
    ${ids.length ? `<div class="grid">${ids.map(id => card(id)).join("")}</div>` : `<div class="empty">Search on the <a href="#/browse">Browse</a> page, then tap <b>+ Own</b> on the books you have.</div>`}
    ${(() => { const no = Object.keys(NOPE).filter(id => B[id]); return no.length ? `<section><h2>Not interested (${no.length})</h2><p class="muted">Hidden everywhere else. Click Undo to bring one back.</p><div class="tablebox"><table><tbody>${no.map(id => `<tr><td>${esc(B[id].poet)}</td><td><a href="#/book/${id}">${esc(B[id].title)}</a></td><td class="btncell">${nopeBtn(id)}</td></tr>`).join("")}</tbody></table></div></section>` : ""; })()}`;
  $("#exp").onclick = () => {
    const out = {}; ownedIds().forEach(id => out[id] = LIB[id] || REPO_LIB[id] || checked);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 0)], {type:"application/json"}));
    a.download = "library.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("#imp").onchange = async e => {
    try {
      const j = JSON.parse(await e.target.files[0].text());
      const list = Array.isArray(j) ? j : Object.keys(j);
      let n = 0; list.map(String).forEach(id => { if (B[id] && !owned(id)) { LIB[id] = (j[id] && typeof j[id] === "string") ? j[id] : checked; n++; } });
      store.set("pw_lib", LIB); pageLibrary();
      const c = $("#libcount"); if (c) c.textContent = ownedIds().length || "";
      alertLine(`Added ${n} ${n === 1 ? "book" : "books"}.`);
    } catch { alertLine("That file isn't a library.json."); }
  };
}
function alertLine(msg) { const p = document.createElement("p"); p.className = "empty"; p.textContent = msg; $(".hero").appendChild(p); }

function pageAbout() {
  app.innerHTML = `<div class="hero prose"><h1>How Poetry Watch works</h1>
  <p>Poetry Watch follows ${Object.keys(B).length.toLocaleString()} ebooks on the US Apple Books store. It started from four lists of poets: living poets, and poets who died in 1990–2026, 1950–1989 and 1900–1949. It now adds every other ebook Apple sells by those poets, novels and translations included, leaving out public-domain reprint outfits. Books you add from an Apple Books link show up too.</p>
  <p>Every morning a small script on GitHub asks Apple's public price API for every book. A book counts as a <b>drop</b> when its price falls below $2.99 after being $2.99 or more, and its edition is in English or Spanish. Apple's own servers sometimes disagree on a price, so each book is read from two of them, and a drop is only listed when they agree. Books that stay cheap aren't listed again until they go back up and drop once more.</p>
  <p><b>Lowest ever</b> means the price matches the lowest Poetry Watch has seen since ${fmtDate(since)}. <b>Likely unofficial</b> flags publishers that look like public-domain reprint outfits rather than the poet's established publisher. Those editions are often poorly formatted or incomplete.</p>
  <p>Subscribe to the <a href="feed.xml">RSS feed</a> to get drops in your reader. The data is plain JSON, free to reuse. Prices can change at any time, so when you open a page, the books on it are checked with Apple again and any price that has gone up is updated. Check the price in Apple Books before you buy.</p>
  <p class="muted">A fan project, not affiliated with Apple.</p></div>`;
}

// ---------- router ----------
function route(keepScroll) {
  const h = decodeURIComponent(location.hash.slice(2));
  const [page, ...rest] = h.split("/"); const arg = rest.join("/");
  document.querySelectorAll("nav a[data-nav]").forEach(a => a.classList.toggle("on", a.dataset.nav === ({"":"drops", day:"drops", book:"", poet:"poets"}[page] ?? page)));
  if (keepScroll !== true) window.scrollTo(0, 0);
  if (page === "browse") pageBrowse({poet: ""});
  else if (page === "library") pageLibrary();
  else if (page === "poets") pagePoets();
  else if (page === "poet") pagePoet(arg);
  else if (page === "book") pageBook(arg);
  else if (page === "day") pageDay(arg);
  else if (page === "about") pageAbout();
  else pageDrops();
  checkLive();
}
Promise.all([...["books", "prices", "drops"].map(f => fetch(`data/${f}.json`, {cache:"no-cache"}).then(r => r.json())),
             fetch("data/library.json", {cache:"no-cache"}).then(r => r.ok ? r.json() : {}).catch(() => ({}))])
  .then(([b, p, d, lib]) => {
    REPO_LIB = Array.isArray(lib) ? Object.fromEntries(lib.map(id => [String(id), "repo"])) : (lib || {});
    MISSING = p.missing || {}; UNSURE = p.unsure || {};
    B = b; const c = $("#libcount"); if (c) c.textContent = ownedIds().length || ""; P = p.books; D = d.history; checked = p.checked; since = p.since || (D[0] && D[0].date) || checked;
    $("#checked").textContent = fmtDate(checked);
    addEventListener("hashchange", route); route();
    const gq = $("#gq"); let gt;
    gq.addEventListener("input", () => { clearTimeout(gt); gt = setTimeout(() => {
      state.q = gq.value; state.n = 60;
      if (location.hash.startsWith("#/browse") && !state.poet) { const q = $("#q"); if (q) q.value = gq.value; renderBrowse(); }
      else { state.max = ""; location.hash = "#/browse"; }
    }, 200); });
    $("#gs").addEventListener("submit", e => { e.preventDefault(); gq.blur(); });
    addEventListener("keydown", e => { if (e.key === "/" && !e.target.closest("input,select,textarea")) { e.preventDefault(); gq.focus(); } });
    addEventListener("keydown", e => {
      if (e.target.closest("input,select,textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
      const a = e.key === "ArrowLeft" ? $('a[rel="prev"]') : e.key === "ArrowRight" ? $('a[rel="next"]') : null;
      if (a) location.hash = a.getAttribute("href");
    });
  })
  .catch(() => { app.innerHTML = `<p class="pad muted">The price data didn't load. Reload the page to try again.</p>`; });
