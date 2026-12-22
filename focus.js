/* A page for one agent or one map: tap a name in Performance or Highlights.
   It follows the game mode and the time filter. Loaded before script.js. */
let focusOn = null; // { key: "agent" | "map", name }

const focusMatches = () => inPeriod(scope()).filter((m) => m[focusOn.key] === focusOn.name);

function openFocus(key, name) {
  focusOn = { key, name };
  renderFocus();
  const dialog = $("focus");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function focusLink(key, name) {
  const link = el("button", "link", name);
  link.type = "button";
  link.addEventListener("click", () => openFocus(key, name));
  return link;
}

function focusMetric(name, value, usual, diff, extra) {
  const card = el("div", "performance-metric");
  const now = el("div", "performance-value");
  now.append(el("strong", diff > 0 ? "r-win" : diff < 0 ? "r-loss" : "", value));
  card.append(el("span", "muted", name), now, el("small", "muted", extra || `${usual} overall`));
  return card;
}

function focusSection(title, ...body) {
  const box = el("section");
  box.append(el("h3", "", title), ...body);
  return box;
}

function focusRow(m, label) {
  const row = el("button", "focus-match match-" + m.result);
  row.type = "button";
  const change = matchRr(m);
  const main = el("span", "", label);
  main.append(el("small", "", [dayName(m.date), clockTime(m)].filter(Boolean).join(" · ")));
  const score = el("span", "", `${m.roundsWon} – ${m.roundsLost}`);
  score.append(el("small", "", `${m.kills} / ${m.deaths} / ${m.assists}`));
  row.append(main, score, el("span", rrClass(change), rrLabel(change)));
  row.setAttribute("aria-label", `${m.result}, ${label}, ${dayName(m.date)}, ${m.roundsWon} to ${m.roundsLost}. Open match details.`);
  row.addEventListener("click", () => openMatch(m.id));
  return row;
}

function renderFocus() {
  if (!focusOn) return;
  const { key, name } = focusOn;
  const other = key === "agent" ? "map" : "agent";
  const all = inPeriod(scope());
  const list = focusMatches();
  const s = summarize(list), usual = summarize(all);
  const changes = list.map(matchRr).filter(Number.isFinite);
  const net = changes.reduce((a, b) => a + b, 0);
  const body = $("focus-body");
  $("focus-title").textContent = name;
  $("focus-sub").textContent = [
    `${s.n} ${s.n === 1 ? "game" : "games"}${periodPhrase()}`,
    $("mode-filter").value === "all" ? "" : $("mode-filter").value,
  ].filter(Boolean).join(" · ");
  if (!s.n) {
    body.replaceChildren(el("p", "empty", `No matches${periodPhrase()}.`));
    return;
  }

  // Coloured only when there are enough games for the difference to mean something.
  const enough = s.n >= 5 && usual.n > s.n;
  const tone = (diff, margin) => (enough && Math.abs(diff) >= margin ? diff : 0);
  const metrics = el("div", "performance-metrics focus-metrics");
  metrics.append(
    focusMetric("Win rate", pct(s.winRate), pct(usual.winRate), tone(s.winRate - usual.winRate, .05)),
    focusMetric("K/D", s.kd.toFixed(2), usual.kd.toFixed(2), tone(s.kd - usual.kd, .05)),
    focusMetric("ACS", String(Math.round(s.acs)), Math.round(usual.acs), tone(s.acs - usual.acs, 10)),
    changes.length
      ? focusMetric("RR", `${net > 0 ? "+" : ""}${net}`, "", net, `${changes.length} ranked ${changes.length === 1 ? "game" : "games"}`)
      : focusMetric("Record", `${s.wins} – ${s.losses}`, "", 0, "Wins and losses")
  );

  const by = el("div");
  groupBy(other, list).forEach((r) => by.append(breakdownRow(r.name, `${r.n} ${r.n === 1 ? "game" : "games"} · K/D ${r.kd.toFixed(2)}`, r.winRate)));
  const sides = el("div"), weapons = el("div");
  renderSides(list, sides);
  renderWeapons(list, weapons);

  const recent = el("div", "focus-matches");
  list.slice(0, 5).forEach((m) => recent.append(focusRow(m, m[other])));
  const more = el("button", "quiet small", `All ${name} matches`);
  more.type = "button";
  more.addEventListener("click", () => {
    resetMatchFilters();
    matchFilters[key] = name;
    $("match-" + key).value = name;
    $("focus").close();
    showTab("matches");
    renderLog(scope());
    window.scrollTo(0, 0);
  });

  body.replaceChildren(
    metrics,
    focusSection(key === "agent" ? "By map" : "By agent", by),
    focusSection("Attack and defence", sides),
    focusSection("Recent matches", recent, more),
    focusSection("Weapons", weapons)
  );
}

function bindFocus() {
  const dialog = $("focus");
  $("focus-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { focusOn = null; });
}
