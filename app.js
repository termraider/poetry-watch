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
const LANG = l => !l ? "" : l.toLowerCase().startsWith("es") ? "Spanish" : l.toLowerCase().startsWith("en") ? "English" : l;
const apple = id => `https://books.apple.com/us/book/id${id}`;
const art = (url, size) => url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${size}x${size}bb.jpg`) : "";

let MISSING = {}; const gone = id => !!MISSING[id];
const cur = id => gone(id) ? null : (P[id] || [])[0] ?? null;
const sortP = id => cur(id) ?? 999;
let B = {}, P = {}, D = [], H = null, checked = "", since = "";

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
  el.innerHTML = el.classList.contains("wide") ? (on ? "✓ In my library" : "+ Add to my library") : (on ? "✓ Owned" : "+ Own");
  el.title = on ? "In your library. Click to remove." : "Mark as in your library";
  const c = el.closest(".card"); if (c) c.classList.toggle("owned", on);
}
const ownBtn = (id, wide) => `<button class="own${wide ? " wide" : ""}${owned(id) ? " on" : ""}" data-own="${id}" aria-pressed="${owned(id)}">${wide ? (owned(id) ? "✓ In my library" : "+ Add to my library") : (owned(id) ? "✓ Owned" : "+ Own")}</button>`;
document.addEventListener("click", e => {
  const b = e.target.closest("[data-own]");
  if (b) { e.preventDefault(); e.stopPropagation(); toggleOwn(b.dataset.own); }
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
  else if (p && p[0] > 0 && p[0] < 2.99 && p[0] <= p[1]) t.push(`<span class="tag atl">Lowest ever</span>`);
  const L = LANG(b.lang);
  if (L === "Spanish") t.push(`<span class="tag es">Spanish</span>`);
  else if (L && L !== "English") t.push(`<span class="tag">${esc(L)}</span>`);
  if (b.tab === "Reprint") t.push(`<span class="tag">Reprint list</span>`);
  if (isReprint(b.pub)) t.push(`<span class="tag rep" title="Publisher looks like a public-domain reprint outfit">Likely unofficial</span>`);
  if (extra.sheet) t.push(`<span class="tag">${esc(b.sheet)}</span>`);
  return t.length ? `<div class="tags">${t.join("")}</div>` : "";
}
function card(id, was, now) {
  const b = B[id] || {poet:"", title:""};
  now = now ?? cur(id);
  return `<a class="card${owned(id) ? " owned" : ""}" href="#/book/${id}">${cover(id)}<div>${ownBtn(id)}
    <div class="poet">${esc(b.poet)}</div><div class="title">${esc(b.title)}</div>
    <div class="price">${was != null ? `<span class="was mono">${money(was)}</span>` : ""}<span class="now mono">${money(now)}</span></div>
    ${tags(id, {sheet:1})}${b.pub ? `<div class="poet" style="margin-top:4px">${esc(b.pub)}</div>` : ""}</div></a>`;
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
    <p>Every morning Poetry Watch checks ${Object.keys(B).length.toLocaleString()} poetry ebooks on Apple Books and lists the English and Spanish editions that dropped below $2.99.</p>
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
  day.drops.filter(r => !(hide && owned(r[5]))).forEach(r => (groups[r[4]] = groups[r[4]] || []).push(r));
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

const state = {q:"", lib:"", sheet:"", max:"paid", tab:"", sort:"price", n:60};
function pageBrowse(params) {
  Object.assign(state, params);
  app.innerHTML = `<div class="hero"><h1>Browse the watchlist</h1><p>All ${Object.keys(B).length.toLocaleString()} watched books with today's Apple Books price and the lowest price seen since ${fmtDate(since)}.</p></div>
  <div class="controls">
    <input id="q" type="search" placeholder="Search poet or title" aria-label="Search poet or title" value="${esc(state.q)}">
    <select id="sheet" aria-label="Sheet"><option value="">All poets</option>${SHEETS.map(s => `<option ${s === state.sheet ? "selected" : ""}>${s}</option>`).join("")}</select>
    <select id="max" aria-label="Price">${[["","Any price"],["paid","$0.99–$2.98 (not free)"],["0.99","$0.99 or less"],["2.99","Under $2.99"],["4.99","$4.99 or less"],["atl","At lowest ever"]].map(([v,l]) => `<option value="${v}" ${v === state.max ? "selected" : ""}>${l}</option>`).join("")}</select>
    <select id="tab" aria-label="Edition"><option value="">All editions</option><option value="Books" ${state.tab === "Books" ? "selected" : ""}>Main list</option><option value="Reprint" ${state.tab === "Reprint" ? "selected" : ""}>Reprint list</option></select>
    <select id="lib" aria-label="Library">${[["","Owned or not"],["not","Not in my library"],["mine","In my library"]].map(([v,l]) => `<option value="${v}" ${v === state.lib ? "selected" : ""}>${l}</option>`).join("")}</select>
    <select id="sort" aria-label="Sort">${[["price","Cheapest first"],["poet","Poet A–Z"],["title","Title A–Z"]].map(([v,l]) => `<option value="${v}" ${v === state.sort ? "selected" : ""}>${l}</option>`).join("")}</select>
  </div><div id="results"></div>`;
  ["q","sheet","max","tab","lib","sort"].forEach(k => $("#" + k).addEventListener("input", e => { state[k] = e.target.value; state.n = 60; renderBrowse(); }));
  renderBrowse();
}
function renderBrowse() {
  const q = state.q.trim().toLowerCase();
  let list = Object.keys(B).filter(id => {
    const b = B[id], p = P[id];
    if (state.sheet && b.sheet !== state.sheet) return false;
    if (state.tab && b.tab !== state.tab) return false;
    if (state.lib && (state.lib === "mine") !== owned(id)) return false;
    if (state.max) { if (!p || cur(id) == null) return false; if (state.max === "atl" ? !(p[0] <= p[1]) : state.max === "paid" ? !(p[0] > 0 && p[0] < 2.99) : (state.max === "2.99" ? p[0] >= 2.99 : p[0] > +state.max)) return false; }
    return !q || (b.poet + " " + b.title).toLowerCase().includes(q);
  });
  const cmp = {price:(a,b) => (sortP(a) - sortP(b)) || B[a].poet.localeCompare(B[b].poet),
               poet:(a,b) => B[a].poet.localeCompare(B[b].poet) || B[a].title.localeCompare(B[b].title),
               title:(a,b) => B[a].title.localeCompare(B[b].title)}[state.sort];
  list.sort(cmp);
  const shown = list.slice(0, state.n);
  $("#results").innerHTML = (shown.length ? `<div class="tablebox"><table><thead><tr><th>Poet</th><th>Title</th><th class="num">Price</th><th class="num">Lowest</th><th>Sheet</th><th></th></tr></thead><tbody>${shown.map(id => {
      const b = B[id], p = P[id] || [];
      return `<tr><td><a href="#/poet/${encodeURIComponent(b.poet)}" style="color:inherit">${esc(b.poet)}</a></td><td><a href="#/book/${id}">${esc(b.title)}</a>${tags(id)}</td><td class="num mono">${gone(id) ? "—" : money(p[0])}</td><td class="num mono">${money(p[1])}</td><td class="muted" style="white-space:nowrap">${esc(b.sheet)}</td><td>${ownBtn(id)}</td></tr>`;
    }).join("")}</tbody></table></div>` : `<div class="empty">No books match.</div>`) +
    `<p class="muted" style="font-size:.9rem">${list.length.toLocaleString()} ${list.length === 1 ? "book" : "books"}${list.length > shown.length ? `, showing ${shown.length}` : ""}</p>` +
    (list.length > shown.length ? `<div class="more"><button id="more">Show more</button></div>` : "");
  const m = $("#more"); if (m) m.onclick = () => { state.n += 120; renderBrowse(); };
}

function pagePoets() {
  const by = {};
  for (const [id, b] of Object.entries(B)) { const x = by[b.poet] = by[b.poet] || {n:0, low:null, sheet:b.sheet}; x.n++; const p = cur(id); if (p != null && (x.low == null || p < x.low)) x.low = p; }
  const names = Object.keys(by).sort((a, b) => a.split(" ").pop().localeCompare(b.split(" ").pop()) || a.localeCompare(b));
  app.innerHTML = `<div class="hero"><h1>Poets</h1><p>${names.length.toLocaleString()} poets, from living writers to those who died in the early 1900s. The number is the cheapest watched ebook right now.</p></div>
  ${SHEETS.map(s => { const ns = names.filter(n => by[n].sheet === s); return ns.length ? `<section><h2>${s}</h2><div class="poets">${ns.map(n => `<a href="#/poet/${encodeURIComponent(n)}"><span>${esc(n)} <span class="muted">(${by[n].n})</span></span><span class="n mono ${by[n].low < 2.99 ? "now" : "muted"}" style="font-size:.9rem">${money(by[n].low)}</span></a>`).join("")}</div></section>` : ""; }).join("")}`;
}
function pagePoet(name) {
  const ids = Object.keys(B).filter(id => B[id].poet === name).sort((a, b) => (sortP(a) - sortP(b)) || B[a].title.localeCompare(B[b].title));
  if (!ids.length) return app.innerHTML = `<p class="pad muted">No books for ${esc(name)}. <a href="#/poets">All poets</a></p>`;
  app.innerHTML = `<p style="margin-top:24px"><a href="#/poets">← All poets</a></p><div class="hero" style="padding-top:8px"><h1>${esc(name)}</h1><p>${esc(B[ids[0]].sheet)} · ${ids.length} watched ${ids.length === 1 ? "ebook" : "ebooks"}</p></div>
    <div class="grid">${ids.map(id => card(id)).join("")}</div>`;
}

async function pageBook(id) {
  const b = B[id];
  if (!b) return app.innerHTML = `<p class="pad muted">That book isn't on the watchlist. <a href="#/browse">Browse</a></p>`;
  const p = P[id] || [];
  app.innerHTML = `<div class="book big">${cover(id, true)}<div>
    <a href="#/poet/${encodeURIComponent(b.poet)}">${esc(b.poet)}</a>
    <h1 style="margin-top:4px">${esc(b.title)}</h1>
    ${gone(id) ? `<div class="empty" style="margin-top:12px">Apple's US store stopped listing this edition on ${fmtDate(MISSING[id])}, so it may have been removed or replaced. Poetry Watch keeps checking in case it comes back. Its last price was ${money(p[0])}.</div>` : `<div class="price" style="margin-top:12px"><span class="now mono" style="font-size:1.6rem">${money(p[0])}</span>${p[0] != null && p[0] <= p[1] ? "" : `<span class="muted">lowest seen ${money(p[1])}${p[2] ? " on " + fmtDate(p[2]) : ""}</span>`}</div>`}
    ${tags(id, {ownTag:1})}
    <dl><dt>Sheet</dt><dd>${esc(b.sheet)}${b.tab === "Reprint" ? " · reprint list" : ""}</dd>${b.pub ? `<dt>Publisher</dt><dd>${esc(b.pub)}</dd>` : ""}${b.lang ? `<dt>Language</dt><dd>${esc(LANG(b.lang))}</dd>` : ""}${b.year ? `<dt>Released</dt><dd>${esc(b.year)}</dd>` : ""}<dt>Checked</dt><dd>${fmtDate(checked)}</dd></dl>
    <a href="${apple(id)}" target="_blank" rel="noopener"><button class="primary">Open in Apple Books</button></a> ${ownBtn(id, true)}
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
      <button id="exp">Download library.json</button>
      <label class="btnlike">Import library.json<input id="imp" type="file" accept="application/json,.json" hidden></label>
    </div>
    <p class="muted" style="font-size:.9rem">Your library is saved in this browser${local ? ` (${local} ${local === 1 ? "book isn't" : "books aren't"} in the repo yet)` : ""}. To keep owned books out of your phone alerts and see them on every device, download <code>library.json</code> and put it in the repo's <code>data</code> folder. Import moves a library between browsers.</p></div>
    ${ids.length ? `<div class="grid">${ids.map(id => card(id)).join("")}</div>` : `<div class="empty">Search on the <a href="#/browse">Browse</a> page, then tap <b>+ Own</b> on the books you have.</div>`}`;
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
  <p>Poetry Watch follows ${Object.keys(B).length.toLocaleString()} poetry ebooks on the US Apple Books store. The poets are grouped into four lists: living poets, and poets who died in 1990–2026, 1950–1989 and 1900–1949.</p>
  <p>Every morning a small script on GitHub asks Apple's public price API for every book. A book counts as a <b>drop</b> when its price falls below $2.99 after being $2.99 or more, and its edition is in English or Spanish. Books that stay cheap aren't listed again until they go back up and drop once more.</p>
  <p><b>Lowest ever</b> means the price matches the lowest Poetry Watch has seen since ${fmtDate(since)}. <b>Likely unofficial</b> flags publishers that look like public-domain reprint outfits rather than the poet's established publisher. Those editions are often poorly formatted or incomplete.</p>
  <p>Subscribe to the <a href="feed.xml">RSS feed</a> to get drops in your reader. The data is plain JSON, free to reuse. Prices can change at any time, so check the price in Apple Books before you buy.</p>
  <p class="muted">A fan project, not affiliated with Apple.</p></div>`;
}

// ---------- router ----------
function route(keepScroll) {
  const h = decodeURIComponent(location.hash.slice(2));
  const [page, ...rest] = h.split("/"); const arg = rest.join("/");
  document.querySelectorAll("nav a[data-nav]").forEach(a => a.classList.toggle("on", a.dataset.nav === ({"":"drops", day:"drops", book:"", poet:"poets"}[page] ?? page)));
  if (keepScroll !== true) window.scrollTo(0, 0);
  if (page === "browse") pageBrowse({});
  else if (page === "library") pageLibrary();
  else if (page === "poets") pagePoets();
  else if (page === "poet") pagePoet(arg);
  else if (page === "book") pageBook(arg);
  else if (page === "day") pageDay(arg);
  else if (page === "about") pageAbout();
  else pageDrops();
}
Promise.all([...["books", "prices", "drops"].map(f => fetch(`data/${f}.json`, {cache:"no-cache"}).then(r => r.json())),
             fetch("data/library.json", {cache:"no-cache"}).then(r => r.ok ? r.json() : {}).catch(() => ({}))])
  .then(([b, p, d, lib]) => {
    REPO_LIB = Array.isArray(lib) ? Object.fromEntries(lib.map(id => [String(id), "repo"])) : (lib || {});
    MISSING = p.missing || {};
    B = b; const c = $("#libcount"); if (c) c.textContent = ownedIds().length || ""; P = p.books; D = d.history; checked = p.checked; since = p.since || (D[0] && D[0].date) || checked;
    $("#checked").textContent = fmtDate(checked);
    addEventListener("hashchange", route); route();
    addEventListener("keydown", e => {
      if (e.target.closest("input,select,textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
      const a = e.key === "ArrowLeft" ? $('a[rel="prev"]') : e.key === "ArrowRight" ? $('a[rel="next"]') : null;
      if (a) location.hash = a.getAttribute("href");
    });
  })
  .catch(() => { app.innerHTML = `<p class="pad muted">The price data didn't load. Reload the page to try again.</p>`; });
