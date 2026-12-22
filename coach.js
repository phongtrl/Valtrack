/* Two short messages on Overview: what happened since your last visit, and one thing to work on.
   Loaded before script.js. */

/* ---------- Since last time ---------- */

const VISIT_GAP = 3 * 60 * 60 * 1000; // opening Valtrack again after this long counts as a new visit
const visitKey = () => "vt:visit:" + matchKey().slice(KEY_MATCHES.length);

// from: the newest match you had seen before this visit. shown: the newest one seen during it. at: when.
function loadVisit() {
  let visit = null;
  try { visit = JSON.parse(store.get(visitKey())); } catch (e) { /* starts over below */ }
  const newest = matches.reduce((t, m) => Math.max(t, matchTime(m)), 0);
  if (!Number.isFinite(visit?.from)) return newest ? { from: newest, shown: newest } : null;
  return Date.now() - visit.at > VISIT_GAP ? { ...visit, from: visit.shown } : visit;
}

function saveVisit(visit, seenAll) {
  const newest = matches.reduce((t, m) => Math.max(t, matchTime(m)), 0);
  store.set(visitKey(), JSON.stringify({ from: seenAll ? newest : visit.from, shown: newest, at: Date.now() }));
}

function renderReturn(all) {
  const box = $("since-last");
  const today = $("session-body").parentElement;
  box.hidden = true;
  today.hidden = false;
  // Only for your own profile, and only counted as seen when Overview is in view.
  if (previousAccount || activeTab !== "overview") return;
  const visit = loadVisit();
  if (!visit) return;
  saveVisit(visit);
  const list = all.filter((m) => matchTime(m) > visit.from);
  if (!list.length) return;

  const s = summarize(list);
  const changes = list.map(matchRr).filter(Number.isFinite);
  const net = changes.reduce((a, b) => a + b, 0);
  const best = list.reduce((a, b) => (b.acs > a.acs ? b : a));
  const line = el("div", "session-main");
  line.append(el("b", "", `${s.wins} W · ${s.losses} L${s.draws ? ` · ${s.draws} D` : ""}`));
  if (changes.length) line.append(el("span", rrClass(net), rrLabel(net)));
  line.append(el("span", "", `K/D ${s.kd.toFixed(2)}`));
  const open = el("button", "link", `${best.agent} on ${best.map} · ${best.acs} ACS`);
  open.type = "button";
  open.addEventListener("click", () => openMatch(best.id));
  const bestLine = el("p", "hint", s.n > 1 ? "Best match: " : "");
  bestLine.append(open);
  $("since-last-body").replaceChildren(line, bestLine);
  $("since-last-count").textContent = `${s.n} new ${s.n === 1 ? "match" : "matches"}`;
  box.hidden = false;
  // Today's card would only repeat this one when every match of today is already in it.
  const day = localDay(Date.now());
  today.hidden = list.length === all.filter((m) => localDay(matchTime(m)) === day).length && list.every((m) => localDay(matchTime(m)) === day);
}

/* ---------- One thing to work on ---------- */

// How far wins out of n is below the expected share, in standard deviations. Small samples give small numbers.
const shortfall = (wins, n, expected) => (n && expected > 0 && expected < 1 ? (expected - wins / n) / Math.sqrt((expected * (1 - expected)) / n) : 0);

// The clearest weak spot in these matches, or null when nothing stands out beyond ordinary luck.
function findAdvice(view) {
  const found = [];
  const add = (score, text, button, open) => { if (score >= 2) found.push({ score, text, button, open }); };

  // Rounds won on one map and side, against the same side on your other maps.
  const maps = new Map();
  view.forEach((m) => {
    if (!m.sides) return;
    const t = maps.get(m.map) || { n: 0, A: [0, 0], D: [0, 0] };
    t.n++;
    ["A", "D"].forEach((k) => { t[k][0] += m.sides[k][0]; t[k][1] += m.sides[k][1]; });
    maps.set(m.map, t);
  });
  maps.forEach((t, map) => {
    [["A", "attack"], ["D", "defence"]].forEach(([k, side]) => {
      const others = [...maps].filter(([name]) => name !== map).reduce((sum, [, o]) => [sum[0] + o[k][0], sum[1] + o[k][1]], [0, 0]);
      if (t.n < 5 || t[k][0] < 50 || others[0] < 50) return;
      const usual = others[1] / others[0];
      add(shortfall(t[k][1], t[k][0], usual), `You win ${pct(t[k][1] / t[k][0])} of your ${side} rounds on ${map}, against ${pct(usual)} on your other maps.`, `See ${map}`, () => openFocus("map", map));
    });
  });

  // Win rate with one agent, against your other agents.
  const agents = groupBy("agent", view);
  agents.forEach((a) => {
    const others = view.filter((m) => m.agent !== a.name);
    if (a.n < 10 || others.length < 10) return;
    const usual = summarize(others).winRate;
    add(shortfall(a.wins, a.n, usual), `You win ${pct(a.winRate)} of your games as ${a.name}, against ${pct(usual)} with your other agents.`, `See ${a.name}`, () => openFocus("agent", a.name));
  });

  // Opening duels, where an even player wins half.
  const duels = view.reduce((t, m) => (m.open ? [t[0] + m.open[0], t[1] + m.open[2]] : t), [0, 0]);
  const taken = duels[0] + duels[1];
  if (taken >= 40) {
    add(shortfall(duels[0], taken, .5), `You lose more opening duels than you win: ${duels[0]} first bloods and ${duels[1]} first deaths.`, "See opening duels", () => {
      showPerformance("combat");
      showTab("performance");
      $("opening").parentElement.scrollIntoView({ block: "center" });
    });
  }
  return found.sort((a, b) => b.score - a.score)[0] || null;
}

function renderAdvice(view) {
  const advice = previousAccount ? null : findAdvice(view); // only for your own profile
  $("advice").hidden = !advice;
  if (!advice) return;
  $("advice-text").textContent = advice.text;
  $("advice-open").textContent = advice.button;
  $("advice-open").onclick = advice.open;
}

function bindCoach() {
  $("since-last-close").addEventListener("click", () => {
    saveVisit({}, true);
    renderReturn(scope());
  });
}
