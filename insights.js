/* Insights: today's session, highlights, trend charts, rank history, teammates and the rank goal.
   Loaded before script.js. It only uses script.js globals when its functions are called. */

const KEY_RR = "vt:rr:";
const KEY_GOAL = "vt:goal";
const CHART_MATCHES = 30;
let rrHistory = []; // newest first: { id, time, change, rr, score, tier }

const localDay = (ms) => new Date(ms).toLocaleDateString("en-CA");
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;

/* ---------- Rank history (RR) ---------- */

const rrKey = () => KEY_RR + lower(account.name) + "#" + lower(account.tag);

function loadRr() {
  try {
    const saved = JSON.parse(store.get(rrKey()) || "[]");
    rrHistory = Array.isArray(saved) ? saved : [];
  } catch (e) {
    rrHistory = [];
  }
}

function mergeRr(entries) {
  const known = new Map(rrHistory.map((h) => [h.id, h]));
  entries.forEach((h) => known.set(h.id, h));
  rrHistory = [...known.values()].sort((a, b) => b.time - a.time).slice(0, 500);
  store.set(rrKey(), JSON.stringify(rrHistory));
}

async function fetchRrHistory(force = false, maxAge = FRESH_MS) {
  if (!force && rrHistory.length && Date.now() - lastFetched("rr") < maxAge) return; // fetched recently: use what is saved
  const owner = rrKey();
  setDataState("rr", "loading");
  try {
    const json = await api(`/valorant/v2/mmr-history/${encodeURIComponent(account.region)}/pc/${encodeURIComponent(account.name)}/${encodeURIComponent(account.tag)}`);
    if (rrKey() !== owner) return; // another profile was opened during the request
    const list = json?.data?.history ?? json?.history ?? (Array.isArray(json?.data) ? json.data : []);
    if (!Array.isArray(list)) throw new Error("Unexpected RR history response.");
    const entries = [];
    list.forEach((h) => {
      const id = String(h?.match_id ?? "");
      const time = Date.parse(h?.date);
      if (!id || !Number.isFinite(time)) return;
      const rr = Number.isFinite(Number(h?.rr)) ? Number(h.rr) : 0;
      const idx = rankIndex(h?.tier?.name);
      entries.push({ id, time, change: Number(h?.last_change) || 0, rr, tier: String(h?.tier?.name || ""), score: idx === null ? (Number(h?.elo) || null) : idx * 100 + rr });
    });
    mergeRr(entries);
    markFetched("rr");
    setDataState("rr", "success");
    renderInsights(scope());
    renderLog(scope());
    if (shieldRank) renderShields(shieldRank);
    if ($("match-detail").open && detailMatch) renderMatchDetail();
  } catch (e) {
    if (rrKey() === owner) setDataState("rr", "error", e.message || "RR history refresh failed.");
    console.warn("Could not load RR history:", e);
  }
}

/* ---------- Today ---------- */

function renderSession(view) {
  const box = $("session-body");
  box.replaceChildren();
  const today = localDay(Date.now());
  const played = view.filter((m) => localDay(matchTime(m)) === today);
  if (!played.length) {
    box.append(el("p", "muted", view.length ? `No matches today. Last played ${shortDate(view[0].date)}.` : "No matches yet."));
  } else {
    const s = summarize(played);
    const competitive = played.filter((m) => /compet/i.test(m.mode));
    const changes = competitive.map(matchRr).filter(Number.isFinite);
    const net = changes.reduce((total, change) => total + change, 0);
    const record = `${s.wins} W · ${s.losses} L${s.draws ? ` · ${s.draws} D` : ""}`;
    const rr = changes.length ? rrLabel(net) : "RR unavailable";
    const coverage = competitive.length ? `Known RR for ${changes.length} of ${competitive.length} ranked games` : "No ranked games in this view";
    const best = played.reduce((top, match) => match.acs > top.acs ? match : top);
    const bestLine = `${best.agent} on ${best.map} · ${best.acs} ACS`;
    const line = el("div", "session-main");
    line.append(el("b", "", record), el("span", "", `K/D ${s.kd.toFixed(2)}`), el("span", "", `ACS ${Math.round(s.acs)}`), el("span", changes.length ? rrClass(net) : "", rr));
    const review = el("button", "link", bestLine);
    review.type = "button";
    review.addEventListener("click", () => openMatch(best.id));
    const bestMatch = el("p", "hint", "Best match: ");
    bestMatch.append(review);
    const privacy = el("label", "consent");
    const includeId = el("input");
    includeId.type = "checkbox";
    privacy.append(includeId, el("span", "", "Include Riot ID on the card"));
    const save = el("button", "quiet small", "Download recap PNG");
    save.type = "button";
    const status = el("p", "hint");
    status.setAttribute("role", "status");
    save.addEventListener("click", () => {
      const player = includeId.checked ? `${account.name}#${account.tag}` : "";
      downloadSessionCard({ today, record, rr, coverage, bestLine, player, mode: $("mode-filter").selectedOptions[0].textContent }, status);
    });
    const share = el("details", "share-recap");
    share.append(el("summary", "", "Share recap"), privacy, save, status);
    box.append(line);
    if (changes.length < competitive.length) box.append(el("p", "hint", coverage));
    box.append(bestMatch, share);
  }
  let streak = 0;
  while (streak < view.length && view[streak].result === view[0].result) streak++;
  if (view.length && view[0].result === "loss" && streak >= 3) box.append(el("p", "note warn", `You have lost ${streak} in a row. A short break can help.`));
  if (view.length && view[0].result === "win" && streak >= 4) box.append(el("p", "note", `${streak} wins in a row.`));
}

function downloadSessionCard(recap, status) {
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    status.textContent = "PNG export is unavailable in this browser.";
    return;
  }
  ctx.fillStyle = "#23251f";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // The logo, drawn from the same shapes as in the page.
  const drawShape = (shape, color, x, y, scale) => {
    ctx.setTransform(scale, 0, 0, scale, x, y);
    ctx.fillStyle = color;
    ctx.fill(new Path2D(shape.getAttribute("d")));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };
  const [tShape, vShape] = document.querySelectorAll("#logo path");
  drawShape(tShape, "#c2a267", 46.4, 26, .94);
  drawShape(vShape, "#f2efe8", 46.4, 26, .94);
  drawShape(document.querySelector("#logo-name path"), "#f2efe8", 154, 88, .0475);
  const rows = [
    [52, 165, "Today’s session"],
    [22, 210, `${recap.today} · ${recap.mode}${recap.player ? ` · ${recap.player}` : ""}`],
    [42, 296, `${recap.record}    /    ${recap.rr}`],
    [22, 342, recap.coverage],
    [22, 431, "Best match by ACS"],
    [32, 477, recap.bestLine]
  ];
  ctx.fillStyle = "#f2efe8";
  for (const [size, y, text] of rows) {
    ctx.font = `${size}px system-ui, sans-serif`;
    ctx.fillText(text, 52, y, 896);
  }
  canvas.toBlob((blob) => {
    if (!blob) {
      status.textContent = "Could not create the recap PNG.";
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = el("a");
    link.href = url;
    link.download = `valtrack-recap-${recap.today}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

/* ---------- Highlights ---------- */

function renderHighlights(view) {
  const list = $("insight-list");
  list.replaceChildren();
  [["map", "map"], ["agent", "agent"]].forEach(([key, word]) => {
    const rows = groupBy(key, view).filter((r) => r.n >= 3).sort((a, b) => b.winRate - a.winRate || b.n - a.n);
    const add = (label, r) => {
      const item = el("li");
      item.append(el("b", "", `${label}: `), focusLink(key, r.name), document.createTextNode(`, ${pct(r.winRate)} win rate over ${r.n} games`));
      list.append(item);
    };
    if (rows.length) add(`Best ${word}`, rows[0]);
    if (rows.length > 1) add(`Weakest ${word}`, rows[rows.length - 1]);
  });
  if (!list.children.length) list.append(el("li", "muted", "Highlights appear once you have 3 or more matches on the same map or agent."));
}

/* ---------- Charts ---------- */

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (parent) parent.append(node);
  return node;
}

// "20 Oct", with the year only when it is not this year.
function shortDate(value) {
  const d = typeof value === "number" ? new Date(value) : new Date(value + "T12:00:00");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

const movingAverage = (values, size) => values.map((_, i) => average(values.slice(Math.max(0, i - size + 1), i + 1)));

// A smooth curve through the points that never overshoots them (monotone cubic interpolation).
function smoothPath(pts) {
  const n = pts.length;
  const f = (v) => v.toFixed(1);
  if (n < 2) return "";
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  t[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${f(pts[i][0] + h)},${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

// One smooth trend line (5-match average) with a node for every match, grid lines and labelled axis.
function chartSvg(values, label, { ref, min, max, fmt, meta = [], onShow, onHide }) {
  const W = 340, H = 150, L = 38, R = 12, T = 14, B = 12;
  const last = values.length - 1;
  const lo = min ?? Math.min(...values);
  const hi = max ?? Math.max(...values);
  const pad = (hi - lo) * 0.12 || 1;
  const y0 = lo - pad, y1 = hi + pad;
  const x = (i) => L + (i * (W - L - R)) / last;
  const y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const n = (v) => v.toFixed(1);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });

  (hi > lo ? [lo, (lo + hi) / 2, hi] : [lo]).forEach((v) => {
    svgEl("line", { class: "chart-grid", x1: L, x2: W - R, y1: n(y(v)), y2: n(y(v)) }, svg);
    svgEl("text", { class: "chart-axis", x: L - 6, y: n(y(v) + 3), "text-anchor": "end" }, svg).textContent = fmt(v);
  });
  if (ref !== undefined && ref > y0 && ref < y1) svgEl("line", { class: "chart-ref", x1: L, x2: W - R, y1: n(y(ref)), y2: n(y(ref)) }, svg);

  const curve = smoothPath(movingAverage(values, 5).map((v, i) => [x(i), y(v)]));
  svgEl("path", { class: "chart-area", d: `${curve} L${n(x(last))},${H - B} L${n(x(0))},${H - B} Z` }, svg);
  svgEl("path", { class: "chart-trend", d: curve }, svg);

  const guide = svgEl("line", { class: "chart-guide", x1: 0, x2: 0, y1: T, y2: H - B }, svg);
  let active = null;
  const activate = (i, dot) => {
    if (active) active.classList.remove("active");
    active = dot;
    dot.classList.add("active");
    guide.style.transform = `translateX(${n(x(i))}px)`;
    guide.classList.add("on");
  };
  const deactivate = () => {
    if (active) active.classList.remove("active");
    active = null;
    guide.classList.remove("on");
  };

  values.forEach((v, i) => {
    const point = svgEl("g", { class: "chart-point" }, svg);
    const hit = svgEl("circle", { class: "chart-hit", cx: n(x(i)), cy: n(y(v)), r: 9 }, point);
    const dot = svgEl("circle", { class: `chart-node ${(meta[i] && meta[i].tone) || ""}${i === last ? " last" : ""}`, cx: n(x(i)), cy: n(y(v)), r: i === last ? 4.5 : 3.2 }, point);
    const show = () => { activate(i, dot); onShow(i, hit); };
    point.addEventListener("pointerenter", show);
    point.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") { deactivate(); onHide(); } }); // a tap on a phone stays until you tap elsewhere
    point.addEventListener("click", show);
  });
  return svg;
}

// A small tooltip that follows the node you point at: it glides between nodes, flips below near the top and stays inside the card.
function placeBubble(card, bubble, anchor, value, info) {
  const row = el("div", "bubble-row");
  row.append(el("b", "", value));
  if (info && info.tag) {
    const tag = el("span", "bubble-tag");
    tag.append(el("i", "bubble-dot"), document.createTextNode(info.tag));
    row.append(tag);
  }
  bubble.replaceChildren(row);
  if (info && info.label) bubble.append(el("span", "bubble-label", info.label));
  bubble.dataset.tone = (info && info.tone) || "";
  const c = card.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  const w = bubble.offsetWidth, h = bubble.offsetHeight;
  const nodeX = a.left + a.width / 2 - c.left;
  const x = Math.min(Math.max(nodeX, w / 2 + 6), c.width - w / 2 - 6);
  const above = a.top - c.top - h - 12 > 0;
  const wasShown = bubble.classList.contains("show");
  if (!wasShown) bubble.classList.add("snap"); // first appearance: fade in place instead of gliding in from the corner
  bubble.classList.toggle("below", !above);
  bubble.style.left = `${x}px`;
  bubble.style.top = `${above ? a.top - c.top - 6 : a.bottom - c.top + 6}px`;
  bubble.style.setProperty("--caret", `${Math.max(-(w / 2 - 12), Math.min(w / 2 - 12, nodeX - x))}px`); // the pointer keeps aiming at the node near the edges
  if (!wasShown) { void bubble.offsetWidth; bubble.classList.remove("snap"); }
  bubble.classList.add("show");
}

function chartCard(title, values, fmt, opts = {}) {
  const card = el("figure", "chart card");
  const head = el("div", "chart-head");
  head.append(el("span", "chart-title", title), el("b", "", values.length ? (opts.head ?? fmt(values[values.length - 1])) : "—"));
  card.append(head);
  if (values.length < 3) {
    card.append(el("p", "empty", "Not enough matches yet."));
    return card;
  }
  const meta = opts.meta || [];
  const bubble = el("div", "chart-bubble");
  bubble.setAttribute("aria-hidden", "true"); // the same numbers are in the chart label for screen readers
  const foot = opts.foot ?? `Average ${fmt(average(values))} over ${values.length} matches`;
  card.append(
    chartSvg(values, `${title}: ${foot}`, {
      ...opts, fmt, meta,
      onShow: (i, anchor) => placeBubble(card, bubble, anchor, fmt(values[i]), meta[i]),
      onHide: () => bubble.classList.remove("show"),
    }),
    el("p", "chart-foot", foot),
    bubble
  );
  return card;
}

function renderCharts(view) {
  const recent = view.slice(0, CHART_MATCHES).reverse(); // oldest first
  const meta = recent.map((m) => ({ tone: m.result, tag: m.result[0].toUpperCase() + m.result.slice(1), label: `${shortDate(m.date)} · ${m.map}${m.agent ? " · " + m.agent : ""}` }));
  const rolling = recent.map((_, i) => {
    const window = recent.slice(Math.max(0, i - 9), i + 1);
    return (window.filter((m) => m.result === "win").length / window.length) * 100;
  });
  const mode = $("mode-filter").selectedOptions[0];
  $("charts-note").textContent = `Last ${recent.length} matches · ${mode ? mode.textContent : "all game modes"}`;
  const mineIn = (m) => (m.details && m.details.players.find(isMine)) || null;
  const played = recent.map((m, i) => ({ p: mineIn(m), meta: meta[i] })).filter((x) => x.p);
  $("charts").replaceChildren(
    chartCard("Combat score", recent.map((m) => m.acs), (v) => String(Math.round(v)), { meta }),
    chartCard("K/D per match", recent.map(kdOf), (v) => v.toFixed(2), { ref: 1, meta }),
    chartCard("Win rate, rolling 10", rolling, (v) => Math.round(v) + "%", { ref: 50, min: 0, max: 100, meta }),
    chartCard("Headshot percentage", played.map((x) => x.p.hs), (v) => Math.round(v) + "%", { meta: played.map((x) => x.meta) }),
    chartCard("Damage per round", played.map((x) => x.p.adr), (v) => String(Math.round(v)), { meta: played.map((x) => x.meta) })
  );
  pickChart(store.get(KEY_CHART));
}

// Phones show one trend at a time; wider screens show them all. Same order as in renderCharts.
const KEY_CHART = "vt:trend-chart";
const CHART_NAMES = ["Combat score", "K/D", "Win rate", "Headshots", "Damage"];

function pickChart(choice) {
  const index = CHART_NAMES[choice] ? Number(choice) : 0;
  [...$("charts").children].forEach((c, i) => c.classList.toggle("picked", i === index));
  [...$("chart-picker").children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
}

// The last ranked games as a small curve on Overview. Tapping it opens the full chart.
function renderRankSpark() {
  const box = $("rank-spark");
  const data = [...rrHistory].filter((h) => h.score !== null).slice(0, 20).reverse();
  box.hidden = data.length < 3;
  if (box.hidden) return;
  const W = 320, H = 92, P = 7;
  const scores = data.map((h) => h.score);
  const lo = Math.min(...scores), hi = Math.max(...scores);
  const pts = scores.map((v, i) => [P + (i * (W - 2 * P)) / (scores.length - 1), P + (1 - (v - lo) / (hi - lo || 1)) * (H - 2 * P)]);
  const curve = smoothPath(pts);
  const net = scores[scores.length - 1] - scores[0];
  const label = `${net > 0 ? "+" : ""}${net} RR`;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  svgEl("path", { class: "chart-area", d: `${curve} L${W - P},${H} L${P},${H} Z` }, svg);
  svgEl("path", { class: "chart-trend", d: curve }, svg);
  const end = pts[pts.length - 1];
  svgEl("circle", { class: "spark-dot", cx: end[0], cy: end[1], r: 4.5 }, svg);
  const head = el("span", "spark-head");
  head.append(el("span", "", `Last ${data.length} ranked games`), el("b", rrClass(net), label));
  box.replaceChildren(head, svg);
  box.setAttribute("aria-label", `Rank history: ${label} over your last ${data.length} ranked games. Open the full chart.`);
}

function renderRrChart() {
  renderRankSpark();
  const box = $("rr-chart");
  box.replaceChildren();
  const start = periodStart();
  const data = [...rrHistory].reverse().filter((h) => h.score !== null && h.time >= start);
  if (data.length < 3) {
    box.append(el("p", "empty", rrHistory.length ? `Not enough ranked games${periodPhrase() || " yet"}.` : "Rank history appears after you press Fetch latest."));
    return;
  }
  const last = data[data.length - 1];
  const net = last.score - data[0].score;
  const meta = data.map((h) => ({ tone: h.change > 0 ? "win" : h.change < 0 ? "loss" : "", tag: `${h.change > 0 ? "+" : h.change < 0 ? "−" : ""}${Math.abs(h.change)} RR`, label: shortDate(h.time) }));
  box.append(chartCard("Rank rating", data.map((h) => h.score), (v) => String(Math.round(v)), {
    head: `${last.tier} · ${last.rr} RR`,
    foot: `${net > 0 ? "+" : ""}${net} RR across ${data.length} ranked games${periodPhrase()}`,
    meta,
  }));
}

/* ---------- Weapons ---------- */

// Adds up the saved weapon data of the matches in view.
function weaponStats(list) {
  const total = new Map();
  const multi = [0, 0, 0, 0];
  let matches = 0;
  list.forEach((m) => {
    if (!m.weapons) return;
    matches++;
    Object.entries(m.weapons.w).forEach(([name, v]) => {
      const t = total.get(name) || [0, 0, 0, 0, 0, 0];
      v.forEach((x, i) => { t[i] += x; });
      total.set(name, t);
    });
    (m.weapons.m || []).forEach((x, i) => { multi[i] += x; });
  });
  const rows = [...total].map(([name, t]) => ({ name, rounds: t[0], damage: t[1], head: t[2], shots: t[3], kills: t[4], deaths: t[5] }));
  return { rows, multi, matches };
}

// A small table. headers: column titles. rows: { name, sub, bar (0 to 1), badge (element), action (element), onClick, cells: [[label shown on phones, value], ...] }; all but name and cells are optional.
const colsFor = (n) => `minmax(0, 2.2fr) repeat(${n}, minmax(64px, 1fr))`;
const emptyNote = (what) => el("p", "empty", `${what} loads with Fetch latest and covers your most recent matches in this game mode.`);

function statTable(headers, rows, cols) {
  const table = el("div", "tbl");
  table.style.setProperty("--cols", cols);
  table.style.setProperty("--n", headers.length - 1);
  if (headers.length > 5) table.classList.add("wide");
  const head = el("div", "tbl-head");
  headers.forEach((h) => head.append(el("span", "", h)));
  table.append(head);
  rows.forEach((r) => {
    const flex = r.badge || r.action;
    const name = el("div", "tbl-name" + (flex ? " with-badge" : ""));
    if (r.badge) name.append(r.badge);
    const text = flex ? el("div", "tbl-text") : name;
    if (r.onClick) {
      const link = el("button", "link", r.name);
      link.type = "button";
      text.append(link);
    } else {
      text.append(el("strong", "", r.name));
    }
    if (r.sub) text.append(el("small", "", r.sub));
    if (flex) name.append(text);
    if (r.action) name.append(r.action);
    if (r.bar !== undefined) {
      const bar = el("div", "bar");
      const fill = el("div", "fill");
      fill.style.width = pct(r.bar);
      bar.append(fill);
      name.append(bar);
    }
    const row = el("div", "tbl-row" + (r.onClick ? " clickable" : ""));
    if (r.onClick) row.addEventListener("click", r.onClick); // the whole row is the tap target; the name button gives keyboard access
    row.append(name);
    r.cells.forEach(([label, value]) => {
      const cell = el("span", "", String(value));
      cell.dataset.label = label;
      row.append(cell);
    });
    table.append(row);
  });
  return table;
}

function chipRow(texts) {
  const chips = el("div", "facts");
  texts.filter(Boolean).forEach((t) => {
    const cut = t.indexOf(": ");
    const fact = el("span", "fact");
    if (cut > 0) fact.append(el("span", "", t.slice(0, cut)), el("b", "", t.slice(cut + 2)));
    else fact.append(el("b", "", t));
    chips.append(fact);
  });
  return chips;
}

function renderWeapons(view, box = $("weapons")) {
  box.replaceChildren();
  const { rows, multi, matches } = weaponStats(view);
  if (!rows.length) {
    box.append(emptyNote("Weapon data"));
    return;
  }
  const totalRounds = rows.reduce((t, r) => t + r.rounds, 0) || 1;
  const perRound = (r) => (r.rounds ? r.kills / r.rounds : 0);
  const top = (list, score) => list.reduce((a, b) => (score(b) > score(a) ? b : a));
  const used = top(rows, (r) => r.rounds);
  const killer = top(rows, (r) => r.kills);
  const deadly = top(rows, (r) => r.deaths);
  const impact = rows.filter((r) => r.rounds >= 15);
  const best = impact.length > 1 ? top(impact, perRound) : null;
  box.append(chipRow([
    used.rounds && `Most used: ${used.name} (${pct(used.rounds / totalRounds)} of rounds)`,
    killer.kills && `Most kills: ${killer.name} (${killer.kills})`,
    best && `Most impact: ${best.name} (${perRound(best).toFixed(2)} kills per round)`,
    deadly.deaths && `Deadliest against you: ${deadly.name} (${deadly.deaths} deaths)`,
  ]));
  const shown = rows.sort((a, b) => b.rounds - a.rounds || b.kills - a.kills).slice(0, 10);
  box.append(statTable(["Weapon", "Rounds", "Kills", "K / round", "ADR", "HS%", "Killed you"], shown.map((r) => ({
    name: r.name,
    bar: r.rounds / totalRounds,
    cells: [
      ["Rounds", r.rounds || "—"], ["Kills", r.kills],
      ["K / round", r.rounds ? perRound(r).toFixed(2) : "—"],
      ["ADR", r.rounds ? Math.round(r.damage / r.rounds) : "—"],
      ["HS%", r.shots ? Math.round((r.head / r.shots) * 100) + "%" : "—"],
      ["Killed you", r.deaths],
    ],
  })), colsFor(6)));
  box.append(el("p", "hint", `Multi-kill rounds across ${matches} ${matches === 1 ? "match" : "matches"}: 2K ${multi[0]} · 3K ${multi[1]} · 4K ${multi[2]} · Ace ${multi[3]}`));
}

/* ---------- Servers ---------- */

function renderServers(view) {
  const box = $("servers");
  box.replaceChildren();
  const played = view.filter((m) => m.server);
  if (!played.length) { box.append(emptyNote("Server data")); return; }
  const rows = groupBy("server", played);
  const decided = rows.filter((r) => r.n >= 5);
  const best = decided.length > 1 ? decided.reduce((a, b) => (b.winRate > a.winRate ? b : a)) : null;
  box.append(chipRow([
    `Most played: ${rows[0].name} (${rows[0].n} ${rows[0].n === 1 ? "game" : "games"})`,
    best && `Highest win rate: ${best.name} (${pct(best.winRate)} over ${best.n} games)`,
    !best && "Highest win rate needs at least 5 games on two or more servers",
  ]));
  box.append(statTable(["Server", "Games", "Win rate", "K/D", "ACS"], rows.map((r) => ({
    name: r.name,
    bar: r.n / played.length,
    cells: [["Games", r.n], ["Win rate", pct(r.winRate)], ["K/D", r.kd.toFixed(2)], ["ACS", Math.round(r.acs)]],
  })), colsFor(4)));
}

/* ---------- Sides, economy and opening duels ---------- */

const newSides = () => ({ A: [0, 0, 0, 0], D: [0, 0, 0, 0] });
const rate = (a) => (a[0] ? pct(a[1] / a[0]) : "—");

function renderSides(view, box = $("sides")) {
  box.replaceChildren();
  const all = newSides();
  const maps = new Map();
  let matches = 0;
  view.forEach((m) => {
    if (!m.sides) return;
    matches++;
    const t = maps.get(m.map) || newSides();
    ["A", "D"].forEach((s) => m.sides[s].forEach((v, i) => { all[s][i] += v; t[s][i] += v; }));
    maps.set(m.map, t);
  });
  if (!matches) { box.append(emptyNote("Side data")); return; }
  const kd = (a) => (a[3] ? (a[2] / a[3]).toFixed(2) : a[2] ? String(a[2]) : "—");
  const rows = [...(maps.size > 1 ? [["All maps", all]] : []), ...[...maps].sort((a, b) => b[1].A[0] + b[1].D[0] - (a[1].A[0] + a[1].D[0]))];
  box.append(statTable(["Map", "Attack won", "Defence won", "Attack K/D", "Defence K/D"], rows.map(([name, t]) => ({
    name,
    cells: [["Attack rounds won", rate(t.A)], ["Defence rounds won", rate(t.D)], ["Attack K/D", kd(t.A)], ["Defence K/D", kd(t.D)]],
  })), colsFor(4)));
}

function renderEconomy(view) {
  const box = $("economy");
  box.replaceChildren();
  const kinds = [["pistol", "Pistol rounds"], ["eco", "Eco"], ["force", "Force-buy"], ["full", "Full buy"]];
  const total = { pistol: [0, 0], eco: [0, 0], force: [0, 0], full: [0, 0], v: [0, 0] };
  let matches = 0;
  view.forEach((m) => {
    if (!m.econ) return;
    matches++;
    Object.keys(total).forEach((k) => m.econ[k].forEach((x, i) => { total[k][i] += x; }));
  });
  if (!matches) { box.append(emptyNote("Economy data")); return; }
  const rounds = kinds.reduce((t, [k]) => t + total[k][0], 0) || 1;
  box.append(chipRow([
    total.v[1] && `Average team loadout: ${Math.round(total.v[0] / total.v[1]).toLocaleString("en")} credits per player and round`,
    total.pistol[0] && `Pistol rounds won: ${rate(total.pistol)}`,
    total.full[0] && `Full-buy rounds won: ${rate(total.full)}`,
  ]));
  box.append(statTable(["Buy type", "Rounds", "Rounds won", "Share"], kinds.map(([k, name]) => ({
    name,
    cells: [["Rounds", total[k][0]], ["Rounds won", rate(total[k])], ["Share of rounds", pct(total[k][0] / rounds)]],
  })), colsFor(3)));
}

function renderOpening(view) {
  const box = $("opening");
  box.replaceChildren();
  const o = [0, 0, 0, 0, 0, 0, 0, 0];
  let matches = 0;
  view.forEach((m) => {
    if (!m.open) return;
    matches++;
    m.open.forEach((x, i) => { o[i] += x; });
  });
  if (!matches) { box.append(emptyNote("Opening duel data")); return; }
  const duels = o[0] + o[2];
  box.append(chipRow([
    duels && `Opening duels won: ${pct(o[0] / duels)} (${o[0]} first bloods, ${o[2]} first deaths)`,
    o[4] && `Your deaths avenged within 5 seconds: ${pct(o[5] / o[4])}`,
    o[6] && `Teammate deaths you avenged: ${pct(o[7] / o[6])}`,
  ]));
  box.append(statTable(["", "Times", "Rounds won"], [
    { name: "You got the first kill", cells: [["Times", o[0]], ["Rounds won", rate([o[0], o[1]])]] },
    { name: "You died first", cells: [["Times", o[2]], ["Rounds won", rate([o[2], o[3]])]] },
  ], colsFor(2)));
}

/* ---------- Clutches, ability use and tilt ---------- */

function renderClutches(view) {
  const box = $("clutches");
  box.replaceChildren();
  const t = new Array(10).fill(0);
  let matches = 0;
  view.forEach((m) => {
    if (!m.clutch) return;
    matches++;
    m.clutch.forEach((x, i) => { t[i] += x; });
  });
  const situations = t.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0);
  const wins = t.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0);
  if (!matches || !situations) {
    box.append(el("p", "empty", matches ? "No clutch situations in these matches yet." : "Clutch data loads with Fetch latest and covers your most recent matches in this game mode."));
    return;
  }
  box.append(chipRow([`Clutches won: ${wins} of ${situations} (${pct(wins / situations)})`]));
  const names = ["1v1", "1v2", "1v3", "1v4", "1v5"];
  box.append(statTable(["Situation", "Times", "Won", "Win rate"], names.map((name, i) => ({
    name,
    cells: [["Times", t[i * 2]], ["Won", t[i * 2 + 1]], ["Win rate", t[i * 2] ? pct(t[i * 2 + 1] / t[i * 2]) : "—"]],
  })).filter((r) => r.cells[0][1] > 0), colsFor(3)));
}

function renderAbilities(view) {
  const box = $("abilities");
  box.replaceChildren();
  const byAgent = new Map();
  const buckets = [[0, 0], [0, 0], [0, 0]];
  let haveBuckets = false;
  view.forEach((m) => {
    if (!m.util) return;
    const t = byAgent.get(m.agent) || { rounds: 0, c: [0, 0, 0, 0] };
    t.rounds += m.util.r;
    m.util.c.forEach((x, i) => { t.c[i] += x; });
    byAgent.set(m.agent, t);
    if (m.util.b) { haveBuckets = true; m.util.b.forEach((b, i) => { buckets[i][0] += b[0]; buckets[i][1] += b[1]; }); }
  });
  const rows = [...byAgent].filter(([, t]) => t.rounds > 0);
  if (!rows.length) { box.append(emptyNote("Ability data")); return; }
  const rounds = rows.reduce((a, [, t]) => a + t.rounds, 0);
  const casts = rows.reduce((a, [, t]) => a + t.c.reduce((x, y) => x + y, 0), 0);
  const ults = rows.reduce((a, [, t]) => a + t.c[3], 0);
  const matches = view.filter((m) => m.util).length;
  const low = buckets[0], high = buckets[2];
  box.append(chipRow([
    `Ability casts per round: ${(casts / rounds).toFixed(1)}`,
    `Ultimates per match: ${(ults / matches).toFixed(1)}`,
    haveBuckets && low[0] >= 20 && high[0] >= 20 && `Rounds won with 4 or more casts: ${pct(high[1] / high[0])}, with 0 to 1 casts: ${pct(low[1] / low[0])}`,
  ]));
  const per = (t, i) => (t.c[i] / t.rounds).toFixed(2);
  box.append(statTable(["Agent", "Rounds", "C", "Q", "E", "X"], rows.sort((a, b) => b[1].rounds - a[1].rounds).slice(0, 8).map(([name, t]) => ({
    name,
    cells: [["Rounds", t.rounds], ["C per round", per(t, 0)], ["Q per round", per(t, 1)], ["E per round", per(t, 2)], ["X per round", per(t, 3)]],
  })), colsFor(5)));
}

// Win rate after a win or a loss, by game number in a session and by time of day. All from the matches you have saved.
function renderTilt(view) {
  const box = $("tilt");
  box.replaceChildren();
  const list = [...view].sort((a, b) => matchTime(a) - matchTime(b));
  if (list.length < 10) { box.append(el("p", "empty", "The tilt check needs at least 10 matches in this game mode.")); return; }
  const after = { win: [], loss: [] };
  const position = new Map();
  const periods = [["Morning (05–11)", []], ["Afternoon (11–17)", []], ["Evening (17–23)", []], ["Night (23–05)", []]];
  let game = 0;
  list.forEach((m, i) => {
    const prev = list[i - 1];
    const sameSession = prev && matchTime(m) - matchTime(prev) <= 2 * 3600e3; // more than 2 hours apart starts a new session
    game = sameSession ? game + 1 : 1;
    if (sameSession && (prev.result === "win" || prev.result === "loss")) after[prev.result].push(m);
    const slot = Math.min(game, 5);
    if (!position.has(slot)) position.set(slot, []);
    position.get(slot).push(m);
    const h = new Date(matchTime(m)).getHours();
    periods[h >= 5 && h < 11 ? 0 : h >= 11 && h < 17 ? 1 : h >= 17 && h < 23 ? 2 : 3][1].push(m);
  });
  const afterWin = summarize(after.win), afterLoss = summarize(after.loss);
  let verdict = "";
  if (afterWin.n >= 10 && afterLoss.n >= 10) {
    const diff = afterLoss.winRate - afterWin.winRate;
    verdict = diff <= -0.12 ? "You win noticeably less right after a loss. A short break may help."
      : diff >= 0.12 ? "You bounce back well after a loss."
      : "There is no big difference between playing after a win and after a loss.";
  }
  box.append(chipRow([
    afterWin.n && `After a win: ${pct(afterWin.winRate)} won (${afterWin.n} games)`,
    afterLoss.n && `After a loss: ${pct(afterLoss.winRate)} won (${afterLoss.n} games)`,
  ]));
  if (verdict) box.append(el("p", "goal-verdict", verdict));
  const row = (name, matches) => {
    const s = summarize(matches);
    return { name, cells: [["Games", s.n], ["Win rate", s.n ? pct(s.winRate) : "—"], ["K/D", s.n ? s.kd.toFixed(2) : "—"]] };
  };
  box.append(el("p", "sub", "By game in a session"));
  box.append(statTable(["Game", "Games", "Win rate", "K/D"], [1, 2, 3, 4, 5].filter((n) => position.has(n)).map((n) => row(n === 5 ? "Game 5 or later" : `Game ${n}`, position.get(n))), colsFor(3)));
  box.append(el("p", "sub", "By time of day"));
  box.append(statTable(["Time", "Games", "Win rate", "K/D"], periods.filter(([, ms]) => ms.length).map(([name, ms]) => row(name, ms)), colsFor(3)));
}

/* ---------- Teammates ---------- */

function renderTeammates(view) {
  const box = $("teammates");
  box.replaceChildren();
  const stats = new Map();
  view.forEach((m) => {
    const me = m.details && m.details.players.find(isMine);
    if (!me) return;
    m.details.players.forEach((p) => {
      if (p === me || p.team !== me.team) return;
      const s = stats.get(p.key) || { name: `${p.name}#${p.tag}`, n: 0, wins: 0 };
      s.n++;
      if (m.result === "win") s.wins++;
      stats.set(p.key, s);
    });
  });
  const rows = [...stats.values()].filter((s) => s.n >= 2).sort((a, b) => b.n - a.n || b.wins - a.wins).slice(0, 8);
  if (!rows.length) {
    box.append(el("p", "empty", "Teammates show up after you have played twice with the same player. Player details load with Fetch latest."));
    return;
  }
  rows.forEach((s) => box.append(breakdownRow(s.name, `${s.n} games together`, s.wins / s.n)));
}

/* ---------- Rank goal ---------- */

/* ---------- Rank climb model ---------- */

// Typical RR for a win or a loss when there is no saved history to learn from.
const TYPICAL_SWING = [14, 17, 19, 20, 20, 21, 23, 26];
const CLIMB_RUNS = 1500;
const CLIMB_CAP = 150;

const typicalSwings = () => ({ wins: TYPICAL_SWING, losses: TYPICAL_SWING, own: false });

// What you really gain and lose per game, taken from your saved rank history.
function rrSwings() {
  const wins = [], losses = [];
  rrHistory.slice(0, 40).forEach((h) => {
    if (h.change > 0) wins.push(h.change);
    else if (h.change < 0) losses.push(-h.change);
  });
  return wins.length >= 4 && losses.length >= 4 ? { wins, losses, own: true } : typicalSwings();
}

// Seeded, so the same question always gives the same answer.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Plays the climb many times. Every game is a win (worth one of your usual wins) with probability winRate, otherwise a loss.
// Returns the median number of games and how many games cover 80% of the runs, or null when fewer than half of the runs get there.
function simulateClimb(gap, winRate, swings) {
  const rand = seededRandom(Math.round(gap * 997 + winRate * 100003));
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const reached = new Array(CLIMB_CAP + 1).fill(0);
  for (let run = 0; run < CLIMB_RUNS; run++) {
    let progress = 0;
    for (let game = 1; game <= CLIMB_CAP; game++) {
      progress += rand() < winRate ? pick(swings.wins) : -pick(swings.losses);
      if (progress >= gap) { reached[game]++; break; }
    }
  }
  let total = 0, median = null, p80 = null;
  for (let game = 1; game <= CLIMB_CAP && p80 === null; game++) {
    total += reached[game] / CLIMB_RUNS;
    if (median === null && total >= 0.5) median = game;
    if (total >= 0.8) p80 = game;
  }
  return median === null || median > 100 ? null : { median, p80 }; // beyond 100 games the estimate means little
}

const gamesLabel = (n) => {
  const x = n < 20 ? n : Math.round(n / 5) * 5; // beyond 20 games the exact number means little
  return x === 1 ? "1 game" : `${x} games`;
};

// Rows of [win rate, label] shared by the compare tab and the rank goal.
function rateRows(withMine) {
  const rows = [[0.5, "50% win rate"], [0.55, "55% win rate"], [0.6, "60% win rate"], [0.65, "65% win rate"]];
  const mine = recentCompetitiveWinRate();
  if (withMine && mine !== null) rows.unshift([mine, `Your recent win rate (${pct(mine)})`]);
  return rows;
}

function catchupEl(title, sub, size, rows, swings) {
  const results = rows.map(([rate]) => simulateClimb(size, rate, swings));
  const max = Math.max(1, ...results.filter(Boolean).map((r) => r.median));
  const card = el("div", "cmp-catchup card");
  card.estimate = results[0];
  card.append(el("h3", "", title), el("p", "sub", sub));
  rows.forEach(([, label], i) => {
    const r = results[i];
    const bar = el("div", "bar");
    const fill = el("div", "fill");
    fill.style.width = r ? Math.max(4, (r.median / max) * 100) + "%" : "0%";
    bar.append(fill);
    const est = el("span", "est" + (r ? "" : " no"));
    est.append(document.createTextNode(r ? `About ${gamesLabel(r.median)}` : "Unlikely"));
    if (r && r.p80) est.append(el("small", "", `80% within ${gamesLabel(r.p80)}`));
    const row = el("div", "cmp-row");
    row.append(el("span", "", label), bar, est);
    card.append(row);
  });
  const basis = swings.own
    ? `Based on your recent ranked games: wins average +${Math.round(average(swings.wins))} RR and losses −${Math.round(average(swings.losses))} RR.`
    : "Assumes typical swings of about 20 RR for a win or a loss.";
  card.append(el("p", "cmp-note", `${basis} Each row replays the climb ${CLIMB_RUNS.toLocaleString("en")} times. Immortal and Radiant are approximated, and demotion protection is ignored.`));
  return card;
}

const rankNameAt = (i) => {
  if (i >= 24) return "Radiant";
  const tier = RANK_TIERS[Math.floor(i / 3)];
  return `${tier[0].toUpperCase()}${tier.slice(1)} ${(i % 3) + 1}`;
};

// Dot plot of your recent wins by RR gained, with the RR you need marked. Green dots would be enough.
function winStrip(wins, gap) {
  const W = 340, H = 72, L = 12, R = 12;
  const lo = Math.min(...wins, gap) - 2, hi = Math.max(...wins, gap) + 2;
  const x = (v) => (L + ((v - lo) / (hi - lo)) * (W - L - R)).toFixed(1);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Your recent wins gave ${Math.min(...wins)} to ${Math.max(...wins)} RR. You need ${gap}.` });
  svgEl("line", { class: "chart-grid", x1: L, x2: W - R, y1: 54, y2: 54 }, svg);
  svgEl("line", { class: "chart-ref", x1: x(gap), x2: x(gap), y1: 12, y2: 58 }, svg);
  svgEl("text", { class: "chart-axis", x: x(gap), y: 8, "text-anchor": "middle" }, svg).textContent = `${gap} needed`;
  const stack = new Map();
  [...wins].sort((a, b) => a - b).forEach((v) => {
    const level = stack.get(v) || 0;
    stack.set(v, level + 1);
    svgEl("circle", { class: "chart-node" + (v >= gap ? " win" : ""), cx: x(v), cy: Math.max(16, 48 - level * 9), r: 4 }, svg);
  });
  svgEl("text", { class: "chart-axis", x: L, y: 69 }, svg).textContent = `+${Math.min(...wins)}`;
  svgEl("text", { class: "chart-axis", x: W - R, y: 69, "text-anchor": "end" }, svg).textContent = `+${Math.max(...wins)}`;
  return svg;
}

function renderGoal() {
  const select = $("goal-select");
  const out = $("goal-result");
  out.replaceChildren();
  if (!rankNow) {
    out.append(el("p", "hint", "Fetch latest to load your current rank first."));
    return;
  }
  const saved = store.get(KEY_GOAL);
  select.value = saved && rankIndex(saved) !== null ? saved : rankNameAt(Math.min(24, Math.floor(rankNow.score / 100) + 1));
  const target = rankIndex(select.value) * 100;
  const gap = target - rankNow.score;
  if (gap <= 0) {
    out.append(el("p", "cmp-summary card", `You are already at or above ${select.value}.`));
    return;
  }

  // Where you are on the way: from the start of your current rank to the target.
  const start = Math.floor(rankNow.score / 100) * 100;
  const progress = el("div", "goal-progress");
  const bar = el("div", "goal-bar");
  const fill = el("div", "fill");
  fill.style.width = pct(Math.min(1, Math.max(0, (rankNow.score - start) / (target - start))));
  bar.append(fill);
  const caption = el("div", "goal-caption");
  caption.append(el("span", "", `${rankNow.name}, ${rankNow.rr} RR`), el("span", "", `${gap} RR to ${select.value}`));
  progress.append(bar, caption);

  // The next game: would one win be big enough?
  const swings = rrSwings();
  const rate = recentCompetitiveWinRate();
  const share = swings.wins.filter((v) => v >= gap).length / swings.wins.length;
  const verdict = share >= 0.85 ? "A win will very likely take you there."
    : share >= 0.6 ? "A win will likely take you there."
    : share >= 0.3 ? "A win may take you there."
    : share > 0 ? "A win is unlikely to be enough on its own."
    : `One win is not enough. You need at least ${Math.ceil(gap / Math.max(...swings.wins))} wins.`;
  const games = catchupEl(`Games to reach ${select.value}`, "How many games it takes, at different win rates", gap, rateRows(true), swings);
  const own = games.estimate; // the first row: your recent win rate, or 50% when there are too few games
  const answer = el("div", "goal-answer");
  answer.append(el("b", "", own ? `About ${gamesLabel(own.median)}` : "Unlikely"), el("span", "", `at a ${pct(rate ?? 0.5)} win rate`));
  out.append(progress, answer, el("p", "goal-verdict", verdict));

  // Only worth showing when a single win could be enough.
  if (share > 0) {
    out.append(el("p", "hint", `${pct(share)} of your usual wins are worth ${gap} RR or more.`));
    if (swings.own) out.append(winStrip(swings.wins, gap), el("p", "chart-foot", `Your last ${swings.wins.length} wins by RR gained. Green dots would be enough.`));
  }
  const more = el("details", "how");
  more.append(el("summary", "", "Compare win rates"), games);
  out.append(more);
}

function bindInsights() {
  $("rank-spark").addEventListener("click", () => { showTab("progress"); $("rr-chart").scrollIntoView({ block: "center" }); });
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".chart-point")) {
      document.querySelectorAll(".chart-bubble.show").forEach((b) => b.classList.remove("show"));
      document.querySelectorAll(".chart-guide.on").forEach((g) => g.classList.remove("on"));
      document.querySelectorAll(".chart-node.active").forEach((d) => d.classList.remove("active"));
    }
  });
  CHART_NAMES.forEach((name, i) => {
    const chip = el("button", "chip", name);
    chip.type = "button";
    chip.addEventListener("click", () => { store.set(KEY_CHART, i); pickChart(i); });
    $("chart-picker").append(chip);
  });
  const select = $("goal-select");
  for (let i = 0; i <= 24; i++) select.append(new Option(rankNameAt(i), rankNameAt(i)));
  select.addEventListener("change", () => {
    store.set(KEY_GOAL, select.value);
    renderGoal();
  });
}

function renderPerformanceComparison() {
  const box = $("performance-comparison");
  box.replaceChildren();
  const ranked = sortMatches(matches.filter((match) => /^competitive$/i.test(match.mode)));
  const recent = summarize(ranked.slice(0, 20));
  const previous = summarize(ranked.slice(20, 40));
  if (!recent.n) {
    box.append(el("p", "hint", "Load competitive matches to see your performance."));
    return;
  }
  const metrics = [
    ["Win rate", "winRate", 100, 1, "%", " pp"],
    ["K/D", "kd", 1, 2, "", ""],
    ["ACS", "acs", 1, 1, "", ""]
  ];
  box.append(el("p", "hint", previous.n ? `Compared with the ${previous.n} before` : `${recent.n} saved so far`));
  const cards = el("div", "performance-metrics");
  for (const [name, key, scale, digits, unit, deltaUnit] of metrics) {
    const now = recent[key] * scale;
    const before = previous[key] * scale;
    const delta = Number((now - before).toFixed(digits));
    const card = el("div", "performance-metric");
    const value = el("div", "performance-value");
    value.append(el("strong", "", now.toFixed(digits) + unit));
    if (previous.n) {
      const direction = delta > 0 ? "↑ " : delta < 0 ? "↓ " : "";
      value.append(el("span", delta > 0 ? "r-win" : delta < 0 ? "r-loss" : "muted", direction + Math.abs(delta).toFixed(digits) + deltaUnit));
    }
    card.append(el("span", "muted", name), value);
    if (previous.n) card.append(el("small", "muted", `Was ${before.toFixed(digits)}${unit}`));
    cards.append(card);
  }
  box.append(cards);
  if (!previous.n) box.append(el("p", "hint", "Save at least 21 competitive matches to compare periods."));
}

// all: every match in the chosen game mode. Today and the comparison of ranked games ignore the time filter.
function renderInsights(all) {
  const view = inPeriod(all);
  renderPerformanceComparison();
  renderSession(all);
  renderHighlights(view);
  renderCharts(view);
  renderRrChart();
  renderTeammates(view);
  renderServers(view);
  renderWeapons(view);
  renderSides(view);
  renderEconomy(view);
  renderOpening(view);
  renderClutches(view);
  renderAbilities(view);
  renderTilt(view);
  renderGoal();
}
