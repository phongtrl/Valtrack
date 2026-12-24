/* Valtrack. Works when opened straight from the file (no server needed). */

const API = "https://valtrack-api.tranphongle.workers.dev";
const KEY_ACCOUNT = "vt:account";
const KEY_MATCHES = "vt:matches:";
const KEY_FAVORITES = "vt:favorites";
const KEY_TAB = "vt:tab";
const KEY_PREVIOUS = "vt:previous";
const KEY_THEME = "vt:theme";
const KEY_BACKUP = "vt:backup";
const KEY_SNOOZE = "vt:backup-snooze";
const KEY_BLOCK = "vt:blocked-until";

const MIN = 60e3;
const DAY = 864e5;
const FRESH_MS = 10 * MIN;    // automatic refreshes leave the API alone for this long
const COOLDOWN_MS = MIN;      // the Fetch latest button waits this long between calls
const KEEP_DETAILS = 150;     // if browser storage fills up, only the newest matches keep player details and rounds
const RING = 2 * Math.PI * 70;

let account = null; // { name, tag, region }
let matches = [];
let matchesReady = false; // false while the saved matches of a profile are being read

const $ = (id) => document.getElementById(id);
const lower = (s) => String(s || "").toLowerCase();
const sum = (list, key) => list.reduce((t, m) => t + m[key], 0);
const pct = (x) => Math.round(x * 100) + "%";
const today = () => new Date().toISOString().slice(0, 10);

const ID_ERROR = "Enter a username and a tag of 3 to 5 letters or numbers, for example lev0nt and 101.";
const sameId = (a, b) => lower(a.name) === lower(b.name) && lower(a.tag) === lower(b.tag);

function parseRiotId(nameText, tagText) {
  let name = String(nameText).trim();
  let tag = String(tagText).trim().replace(/^#/, "");
  const i = name.lastIndexOf("#");
  if (i > 0 && !tag) { // someone pasted "name#tag" into the first box
    tag = name.slice(i + 1).trim();
    name = name.slice(0, i).trim();
  }
  return name && /^[A-Za-z0-9]{3,5}$/.test(tag) ? { name, tag, region: null } : null;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------- Browser storage (guarded: it can be unavailable) ---------- */

const store = {
  get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
};

function ago(ms) {
  const minutes = Math.round(ms / MIN);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

// Runs loader() at most once per maxAge and keeps the result in the browser, so repeat visits don't call the API.
async function cached(key, maxAge, loader) {
  const slot = "vt:cache:" + key;
  try {
    const hit = JSON.parse(store.get(slot) || "null");
    if (hit && Date.now() - hit.t < maxAge) return hit.v;
  } catch (e) { /* ignore a damaged entry */ }
  const v = await loader();
  store.set(slot, JSON.stringify({ t: Date.now(), v }));
  return v;
}

// The saved copy written by cached(), whatever its age: { t, v } or null.
function savedCopy(key) {
  try { return JSON.parse(store.get("vt:cache:" + key) || "null"); } catch (e) { return null; }
}

const fetchedKey = () => "vt:fetched:" + lower(account.name) + "#" + lower(account.tag);
function fetchedTimes() {
  try { return JSON.parse(store.get(fetchedKey()) || "{}") || {}; } catch (e) { return {}; }
}
const lastFetched = (kind) => Number(fetchedTimes()[kind]) || 0;
const markFetched = (kind, timestamp = Date.now()) => { store.set(fetchedKey(), JSON.stringify({ ...fetchedTimes(), [kind]: timestamp })); renderFreshness(); };

const matchKey = () => KEY_MATCHES + lower(account.name) + "#" + lower(account.tag);

// Only for browsers without a database, see storage.js.
function saveMatchesLocally(owner, list) {
  if (store.set(owner, JSON.stringify(list))) return;
  // Storage is full: keep every match, but drop the heavy player details and rounds from the oldest ones.
  const slim = sortMatches(list).map((m, i) => {
    if (i < KEEP_DETAILS || !(m.details || m.timeline)) return m;
    const { details, timeline, mapLocationsSaved, ...rest } = m;
    return rest;
  });
  if (store.set(owner, JSON.stringify(slim))) {
    if (matchKey() === owner) matches = slim;
    setStatus("Browser storage is nearly full, so older matches were saved without player details. Export a backup soon.", true);
  } else {
    setStatus("Couldn't save in this browser. Use Export to keep your data.", true);
  }
}

// Earlier versions saved tied games as losses; the score tells the truth.
const normalizeMatch = (m) => (m && m.result === "loss" && m.roundsWon === m.roundsLost ? { ...m, result: "draw" } : m);

/* ---------- Start up ---------- */

function applyTheme() {
  const pref = store.get(KEY_THEME) || "auto";
  const dark = pref === "dark" || (pref === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#121411" : "#F2EFE8";
  const toggle = $("theme-toggle");
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
}

function registerServiceWorker() {
  // Only works when served over http(s), not when opened straight from a file.
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
}

function init() {
  applyTheme();
  registerServiceWorker();
  bindEvents();
  bindPeriod();
  bindFocus();
  bindCoach();
  showTab(store.get(KEY_TAB) || "overview");

  let saved = null;
  try { saved = JSON.parse(store.get(KEY_ACCOUNT)); } catch (e) { /* none */ }
  try { previousAccount = JSON.parse(store.get(KEY_PREVIOUS)); } catch (e) { previousAccount = null; }
  if (saved && saved.name && saved.tag) openAccount(saved);
  else showWelcome();
  hideSplash();
}

function hideSplash() {
  const splash = $("splash");
  if (!splash) return;
  // Phones often paint late, so count from when the logo animation really started, not from page load.
  const anim = splash.querySelector(".splash-line")?.getAnimations?.()[0];
  const elapsed = anim ? (anim.startTime === null ? 0 : document.timeline.currentTime - anim.startTime) : performance.now();
  setTimeout(() => {
    splash.classList.add("is-done");
    setTimeout(() => splash.remove(), 500);
  }, Math.max(0, 1100 - elapsed));
}

function showWelcome() {
  $("app").hidden = true;
  $("welcome").hidden = false;
  renderFavorites();
  $("riot-name").focus();
}

async function openAccount(acc) {
  account = { ...acc, region: acc.region || savedCopy(regionCacheKey(acc))?.v || null };
  store.set(KEY_ACCOUNT, JSON.stringify(account));
  rememberRecentProfile(account);
  matches = [];
  matchesReady = false;
  loadRr();
  const owner = account;
  const saved = await loadMatches();
  if (account !== owner) return; // another profile was opened meanwhile
  matches = saved;
  matchesReady = true;
  resetMatchFilters();
  rankNow = null;
  $("welcome").hidden = true;
  $("app").hidden = false;
  $("who").replaceChildren(document.createTextNode(account.name), el("small", "", "#" + account.tag));
  $("change-name").closest(".topbar").classList.toggle("long-name", account.name.length > 6); // phones: room for the name first
  $("change-name").replaceChildren(document.createTextNode(account.name), el("small", "", "#" + account.tag));
  setStatus(matches.length ? "" : "No matches saved yet. Press Fetch latest to load them.");
  updateFavoriteButton();
  renderFavorites();
  render();
  void fetchRankStats(false, Infinity);
}

function setStatus(message, isError = false) {
  const node = $("status");
  node.textContent = message;
  node.className = isError ? "error" : "";
}

/* ---------- Lookup (HenrikDev API) ---------- */

async function api(path) {
  const wait = (Number(store.get(KEY_BLOCK)) || 0) - Date.now();
  if (wait > 0) { // HenrikDev recently said "too many requests": don't ask again until the pause is over
    const err = new Error(`HenrikDev asked us to slow down. Try again in ${Math.ceil(wait / 1000)} seconds.`);
    err.status = 429;
    throw err;
  }
  const url = API + path;
  let res;
  try {
    res = await fetch(url, { headers: { "Accept": "application/json" }, cache: "no-store" });
  } catch (e) {
    const err = new Error("Could not reach HenrikDev. Check your internet connection, browser console, and API status.");
    err.status = 0;
    throw err;
  }
  let json = null;
  try { json = await res.json(); } catch (_) {}
  if (!res.ok) {
    if (res.status === 429) store.set(KEY_BLOCK, String(Date.now() + Math.min(Number(res.headers.get("retry-after")) || 60, 300) * 1000));
    const apiMessage = json?.errors?.map(x => x.message).filter(Boolean).join("; ") || json?.message || json?.error;
    const messages = {
      400: "The API rejected the request. Check the Riot ID and region/platform.",
      401: "The API key was rejected. Check your HenrikDev dashboard and try a replacement key.",
      403: "Access denied. The key may be invalid, restricted, or not permitted for this endpoint.",
      404: "No player or match history was found. Check the Riot ID, tag, and region.",
      429: "HenrikDev rate limit reached. Wait about a minute, then try again.",
      500: "HenrikDev returned a server error. Check its status page and try again later.",
      502: "HenrikDev is temporarily unavailable. Try again later.",
      503: "HenrikDev is temporarily unavailable. Try again later."
    };
    const err = new Error((messages[res.status] || `HenrikDev request failed (HTTP ${res.status}).`) + (apiMessage ? ` Details: ${apiMessage}` : ""));
    err.status = res.status;
    throw err;
  }
  if (!json || typeof json !== "object") throw new Error("HenrikDev returned an unexpected response (not JSON).");
  if (Array.isArray(json.errors) && json.errors.length && !Array.isArray(json.data)) {
    throw new Error(json.errors.map(x => x.message).filter(Boolean).join("; ") || "HenrikDev returned an API error.");
  }
  return json;
}

const regionCacheKey = ({ name, tag }) => `region:${lower(name)}#${lower(tag)}`;

async function lookupRegion(name = account.name, tag = account.tag) {
  return cached(regionCacheKey({ name, tag }), 30 * DAY, async () => {
    const json = await api(`/valorant/v2/account/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`);
    const region = json.data?.region;
    if (!region) throw new Error("Could not find the region for this Riot ID.");
    return region;
  });
}

async function resolveProfileRegion(owner) {
  if (!owner.region) owner.region = await lookupRegion(owner.name, owner.tag);
  if (account === owner) store.set(KEY_ACCOUNT, JSON.stringify(owner));
  return owner.region;
}

const playerKey = (p) => String(p?.puuid || `${lower(p?.name)}#${lower(p?.tag)}`);
const roundId = (r, i) => (Number.isFinite(r?.id) ? r.id : i);
const buyKind = (id, avg) => (id === 0 || id === 12 ? "pistol" : avg < 1800 ? "eco" : avg < 3300 ? "force" : "full");

function endType(text) {
  const t = lower(text);
  return t.includes("defus") ? "defuse" : t.includes("detonat") ? "bomb" : t.includes("elimin") ? "elim" : t.includes("surrender") ? "ff" : t ? "time" : "";
}

// Attackers plant the spike and defenders defuse it, which shows the sides in those rounds. The sides swap after round 12.
// Returns a function that gives "A" or "D" for my team in a round, or null when unknown.
function sideFinder(rounds, other, myTeam) {
  const evidence = new Map();
  const votes = new Map();
  rounds.forEach((r, i) => {
    const id = roundId(r, i);
    const planter = String(r?.plant?.player?.team ?? "");
    const defuser = String(r?.defuse?.player?.team ?? "");
    const attackers = planter || (defuser ? other(defuser) : "");
    if (!attackers) return;
    evidence.set(id, attackers);
    const firstHalf = id < 12 ? attackers : id < 24 ? other(attackers) : null;
    if (firstHalf) votes.set(firstHalf, (votes.get(firstHalf) || 0) + 1);
  });
  let first = null;
  votes.forEach((n, team) => { if (!first || n > votes.get(first)) first = team; });
  return (id) => {
    const attackers = id >= 24 ? evidence.get(id) : first ? (id < 12 ? first : other(first)) : null;
    return attackers ? (attackers === myTeam ? "A" : "D") : null;
  };
}

function extractDetails(m, played, teamId) {
  const list = Array.isArray(m?.players) ? m.players : [];
  const idOf = playerKey;
  const players = list.map((p) => {
    const s = p?.stats || {};
    const head = Number(s.headshots) || 0;
    const shots = head + (Number(s.bodyshots) || 0) + (Number(s.legshots) || 0);
    return {
      key: idOf(p),
      name: String(p?.name || "Unknown"), tag: String(p?.tag || ""),
      team: String(p?.team_id ?? p?.team ?? ""),
      agent: String(p?.agent?.name || "Unknown"),
      tier: String(p?.tier?.name || ""),
      kills: Number(s.kills) || 0, deaths: Number(s.deaths) || 0, assists: Number(s.assists) || 0,
      acs: played > 0 ? Math.round((Number(s.score) || 0) / played) : 0,
      adr: played > 0 ? Math.round((Number(s.damage?.dealt) || 0) / played) : 0,
      hs: shots ? Math.round((head / shots) * 100) : 0,
      fb: 0, fd: 0,
    };
  });
  if (!players.length) return null;

  const index = new Map(players.map((p, i) => [p.key, i]));
  const duelCount = new Map();
  const opening = new Map(); // round -> earliest kill of that round
  (Array.isArray(m?.kills) ? m.kills : []).forEach((k) => {
    const killer = index.get(idOf(k?.killer));
    const victim = index.get(idOf(k?.victim));
    if (killer === undefined || victim === undefined) return;
    const key = killer + ">" + victim;
    duelCount.set(key, (duelCount.get(key) || 0) + 1);
    const time = Number(k?.time_in_round_in_ms);
    if (Number.isFinite(k?.round) && Number.isFinite(time) && (!opening.has(k.round) || time < opening.get(k.round).time)) {
      opening.set(k.round, { time, killer, victim });
    }
  });
  opening.forEach(({ killer, victim }) => { players[killer].fb++; players[victim].fd++; });

  const teams = {};
  (Array.isArray(m?.teams) ? m.teams : []).forEach((t) => {
    const id = String(t?.team_id ?? t?.team ?? "");
    if (id) teams[id] = { won: Number(t?.rounds?.won) || 0, lost: Number(t?.rounds?.lost) || 0 };
  });
  const duels = [...duelCount].map(([key, n]) => [...key.split(">").map(Number), n]);
  return { myTeam: String(teamId ?? ""), teams, players, duels };
}

// Weapons for the tracked player in one match. Per weapon: [rounds bought, damage, headshots, shots, kills, times killed by it].
// Also how many rounds had 2, 3, 4 and 5 kills. Kills come from the kill feed; rounds, damage and headshots from each round's loadout.
function extractWeapons(m, me) {
  const mine = String(me?.puuid || "");
  if (!mine) return null;
  const puuidOf = (p) => String(p?.puuid || p?.player_puuid || "");
  const label = (w) => (w && w.type === "Ability" ? "Abilities" : String(w?.name || "").trim() || "Other");
  const table = {};
  const row = (name) => (table[name] = table[name] || [0, 0, 0, 0, 0, 0]);

  const perRound = new Map();
  (Array.isArray(m?.kills) ? m.kills : []).forEach((k) => {
    const killer = puuidOf(k?.killer), victim = puuidOf(k?.victim);
    if (killer === mine && victim !== mine) {
      row(label(k.weapon))[4]++;
      perRound.set(k.round, (perRound.get(k.round) || 0) + 1);
    } else if (victim === mine && killer !== mine) {
      row(label(k.weapon))[5]++;
    }
  });
  (Array.isArray(m?.rounds) ? m.rounds : []).forEach((round) => {
    const entries = round?.stats ?? round?.player_stats ?? [];
    const s = entries.find((e) => puuidOf(e?.player) === mine || String(e?.player_puuid || "") === mine);
    const weapon = String(s?.economy?.weapon?.name || "").trim();
    if (!s || !weapon) return;
    const r = row(weapon);
    r[0]++;
    (s.damage_events || []).forEach((d) => {
      const head = Number(d?.headshots) || 0;
      r[1] += Number(d?.damage) || 0;
      r[2] += head;
      r[3] += head + (Number(d?.bodyshots) || 0) + (Number(d?.legshots) || 0);
    });
  });
  if (!Object.keys(table).length) return null;
  const counts = [...perRound.values()];
  return { w: table, m: [2, 3, 4, 5].map((n) => counts.filter((c) => (n === 5 ? c >= 5 : c === n)).length) };
}

// The tracked player's rounds: which side they were on, how the team bought, and the opening duels and trades.
// sides: per side [rounds, rounds won, kills, deaths]. econ: per buy type [rounds, rounds won] plus [total loadout, rounds].
// open: [first bloods, won after, first deaths, won after, deaths, avenged within 5 s, teammate deaths, avenged by you].
function extractRounds(m, me, teamId) {
  const mine = String(me?.puuid || "");
  const rounds = Array.isArray(m?.rounds) ? m.rounds : [];
  if (!mine || !rounds.length) return null;
  const myTeam = String(teamId ?? "");
  const players = Array.isArray(m?.players) ? m.players : [];
  const puuidOf = (p) => String(p?.puuid || "");
  const teamOf = new Map(players.map((p) => [puuidOf(p), String(p?.team_id ?? "")]));
  const teamIds = [...new Set(teamOf.values())].filter(Boolean);
  const other = (t) => teamIds.find((x) => x !== t);
  const rid = roundId;
  const won = (r) => String(r?.winning_team ?? "") === myTeam;
  const kills = Array.isArray(m?.kills) ? m.kills : [];
  const sideOf = sideFinder(rounds, other, myTeam);

  const sides = { A: [0, 0, 0, 0], D: [0, 0, 0, 0] };
  let sideKnown = false;
  rounds.forEach((r, i) => {
    const side = sideOf(rid(r, i));
    if (!side) return;
    sideKnown = true;
    sides[side][0]++;
    if (won(r)) sides[side][1]++;
  });
  kills.forEach((k) => {
    const side = sideOf(k?.round);
    if (!side) return;
    if (puuidOf(k.killer) === mine && puuidOf(k.victim) !== mine) sides[side][2]++;
    if (puuidOf(k.victim) === mine && puuidOf(k.killer) !== mine) sides[side][3]++;
  });

  // Buy type from the team's average loadout value per player at the start of the round.
  const econ = { pistol: [0, 0], eco: [0, 0], force: [0, 0], full: [0, 0], v: [0, 0] };
  rounds.forEach((r, i) => {
    const id = rid(r, i);
    const values = (r?.stats ?? r?.player_stats ?? [])
      .filter((s) => String(s?.player?.team ?? teamOf.get(puuidOf(s?.player)) ?? "") === myTeam)
      .map((s) => Number(s?.economy?.loadout_value))
      .filter(Number.isFinite);
    if (!values.length) return;
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const kind = buyKind(id, avg);
    econ[kind][0]++;
    if (won(r)) econ[kind][1]++;
    econ.v[0] += avg;
    econ.v[1]++;
  });

  const open = [0, 0, 0, 0, 0, 0, 0, 0];
  const byRound = new Map();
  kills.forEach((k) => { if (!byRound.has(k?.round)) byRound.set(k?.round, []); byRound.get(k?.round).push(k); });
  const roundById = new Map(rounds.map((r, i) => [rid(r, i), r]));
  const time = (k) => Number(k?.time_in_round_in_ms);
  byRound.forEach((list, id) => {
    list.sort((a, b) => time(a) - time(b));
    const round = roundById.get(id);
    const opener = list[0];
    if (opener && Number.isFinite(time(opener))) {
      if (puuidOf(opener.killer) === mine) { open[0]++; if (round && won(round)) open[1]++; }
      else if (puuidOf(opener.victim) === mine) { open[2]++; if (round && won(round)) open[3]++; }
    }
    list.forEach((k) => {
      const killer = puuidOf(k.killer), victim = puuidOf(k.victim);
      const revenge = list.find((x) => puuidOf(x.victim) === killer && time(x) >= time(k) && time(x) - time(k) <= 5000);
      if (victim === mine && killer !== mine) {
        open[4]++;
        if (revenge && teamOf.get(puuidOf(revenge.killer)) === myTeam) open[5]++;
      } else if (victim !== mine && teamOf.get(victim) === myTeam && teamOf.get(killer) !== myTeam) {
        open[6]++;
        if (revenge && puuidOf(revenge.killer) === mine) open[7]++;
      }
    });
  });

  // Clutches: you are the last one alive on your team against one or more enemies. Counted as won when you survive and your team takes the round.
  // clutch: [situations, won] for 1v1, 1v2, 1v3, 1v4 and 1v5, in that order.
  const clutch = new Array(10).fill(0);
  byRound.forEach((list, id) => {
    const alive = new Set(players.map(puuidOf).filter(Boolean));
    let foes = 0;
    list.forEach((k) => {
      alive.delete(puuidOf(k.victim));
      if (foes || !alive.has(mine)) return;
      const living = [...alive];
      if (living.filter((p) => teamOf.get(p) === myTeam).length === 1) foes = living.filter((p) => teamOf.get(p) !== myTeam).length;
    });
    if (!foes) return;
    const round = roundById.get(id);
    clutch[(foes - 1) * 2]++;
    if (round && won(round) && alive.has(mine)) clutch[(foes - 1) * 2 + 1]++;
  });

  // Ability use: casts of the C, Q, E and X abilities, and how often you win rounds with little or a lot of utility.
  // util.c: casts for the whole match, util.r: rounds, util.b: [rounds, rounds won] with 0-1, 2-3 and 4+ casts (only if the data has them per round).
  const slotOf = (key) => {
    const k = String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (/^(grenade|c)/.test(k)) return 0;
    if (/^(ability1|q)/.test(k)) return 1;
    if (/^(ability2|e)/.test(k)) return 2;
    if (/^(ultimate|x)/.test(k)) return 3;
    return -1;
  };
  const castsOf = (obj) => {
    const c = [0, 0, 0, 0];
    Object.entries(obj && typeof obj === "object" ? obj : {}).forEach(([k, v]) => { const s = slotOf(k); if (s >= 0) c[s] += Number(v) || 0; });
    return c;
  };
  const util = { c: castsOf(me?.ability_casts), r: rounds.length };
  const buckets = [[0, 0], [0, 0], [0, 0]];
  let perRound = false;
  rounds.forEach((r) => {
    const entry = (r?.stats ?? r?.player_stats ?? []).find((e) => puuidOf(e?.player) === mine);
    if (!entry || !entry.ability_casts || typeof entry.ability_casts !== "object") return;
    perRound = true;
    const n = castsOf(entry.ability_casts).reduce((a, b) => a + b, 0);
    const b = buckets[n <= 1 ? 0 : n <= 3 ? 1 : 2];
    b[0]++;
    if (won(r)) b[1]++;
  });
  if (perRound) util.b = buckets;

  const out = {};
  if (clutch.some(Boolean)) out.clutch = clutch;
  if (util.c.some(Boolean) || perRound) out.util = util;
  if (sideKnown) out.sides = sides;
  if (econ.v[1]) out.econ = econ;
  if (byRound.size) out.open = open;
  return Object.keys(out).length ? out : null;
}

// Every round: w = my team won, e = how it ended, s = my side, b = [my team's, opponents'] average loadout,
// p = [planter, time, site], d = [defuser, time], k = [[killer, victim, time]]. Players are indexes into details.players, -1 when unknown; times are seconds.
function extractTimeline(m, teamId, details) {
  if (!details) return null;
  const rounds = Array.isArray(m?.rounds) ? m.rounds : [];
  const myTeam = String(teamId ?? "");
  const index = new Map(details.players.map((p, i) => [p.key, i]));
  const who = (p) => (p ? index.get(playerKey(p)) ?? -1 : -1);
  const teamOf = (p) => String(p?.team ?? details.players[who(p)]?.team ?? "");
  const teamIds = [...new Set(details.players.map((p) => p.team))].filter(Boolean);
  const other = (t) => teamIds.find((x) => x !== t);
  const sideOf = sideFinder(rounds, other, myTeam);
  const secs = (ms) => Math.round((Number(ms) || 0) / 1000);
  const kills = new Map();
  (Array.isArray(m?.kills) ? m.kills : []).forEach((k) => {
    const victim = who(k?.victim ?? (k?.victim_puuid ? { puuid: k.victim_puuid } : null));
    if (victim < 0) return;
    const killer = who(k?.killer ?? (k?.killer_puuid ? { puuid: k.killer_puuid } : null));
    if (!kills.has(k.round)) kills.set(k.round, []);
    kills.get(k.round).push([killer, victim, secs(k.time_in_round_in_ms ?? k.kill_time_in_round), ...matchKillCoordinates(k)]);
  });
  return rounds.map((r, i) => {
    const id = roundId(r, i);
    const out = { w: String(r?.winning_team ?? "") === myTeam ? 1 : 0, e: endType(r?.result ?? r?.end_type) };
    const side = sideOf(id);
    if (side) out.s = side;
    const stats = r?.stats ?? r?.player_stats ?? [];
    const avg = (team) => {
      const v = stats.filter((s) => teamOf(s?.player) === team).map((s) => Number(s?.economy?.loadout_value)).filter(Number.isFinite);
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
    const buys = [avg(myTeam), avg(other(myTeam))];
    if (buys.some((v) => v !== null)) out.b = buys;
    if (r?.plant) out.p = [who(r.plant.player), secs(r.plant.round_time_in_ms), String(r.plant.site || "")];
    if (r?.defuse) out.d = [who(r.defuse.player), secs(r.defuse.round_time_in_ms)];
    const list = (kills.get(id) || []).sort((a, b) => a[2] - b[2]);
    if (list.length) out.k = list;
    return out;
  });
}

function parseMatch(m, who = account) {
  const meta = m?.metadata || m?.meta || {};
  const players = Array.isArray(m?.players) ? m.players : [];
  const me = players.find((p) => {
    const riotId = p?.name || p?.game_name || p?.riot_id_name || p?.riotIdName;
    const tag = p?.tag || p?.tag_line || p?.riot_id_tag || p?.riotIdTag;
    return lower(riotId) === lower(who.name) && lower(tag) === lower(who.tag);
  });
  if (!me || !(meta.match_id || meta.id)) return null;

  const teamId = me.team_id ?? me.team;
  const teams = Array.isArray(m?.teams) ? m.teams : [];
  const team = teams.find(t => lower(t?.team_id ?? t?.team) === lower(teamId));
  let won = Number(team?.rounds?.won ?? team?.rounds_won ?? team?.roundsWon);
  let lost = Number(team?.rounds?.lost ?? team?.rounds_lost ?? team?.roundsLost);
  if (!Number.isFinite(won) || !Number.isFinite(lost)) { won = NaN; lost = NaN; }

  // Some API response variants expose round outcomes as a list.
  if (!Number.isFinite(won) || !Number.isFinite(lost) || won + lost === 0) {
    const roundList = Array.isArray(m?.rounds) ? m.rounds : [];
    const scores = { blue: 0, red: 0 };
    roundList.forEach(r => {
      const winner = lower(r?.winning_team ?? r?.winningTeam ?? r?.winner);
      if (winner.includes("blue")) scores.blue++;
      if (winner.includes("red")) scores.red++;
    });
    const side = lower(teamId);
    if (side.includes("blue")) { won = scores.blue; lost = scores.red; }
    else if (side.includes("red")) { won = scores.red; lost = scores.blue; }
  }

  const stats = me?.stats || {};
  const kills = Number(stats.kills ?? me.kills ?? 0);
  const deaths = Number(stats.deaths ?? me.deaths ?? 0);
  const assists = Number(stats.assists ?? me.assists ?? 0);
  const score = Number(stats.score ?? me.score ?? 0);
  const played = (Number.isFinite(won) ? won : 0) + (Number.isFinite(lost) ? lost : 0);

  let result = "draw";
  if (played > 0 && won === lost && team?.won !== true && team?.has_won !== true) result = "draw"; // a tied score is a draw, although the API marks both teams as not winning
  else if (team?.won === true || team?.has_won === true) result = "win";
  else if (team?.won === false || team?.has_won === false) result = "loss";
  else if (played > 0) result = won > lost ? "win" : won < lost ? "loss" : "draw";

  if (![kills, deaths, assists].every(Number.isFinite)) return null;
  const started = meta.started_at ?? meta.game_start ?? meta.startedAt ?? meta.game_start_patched;
  const startedMs = typeof started === "number" ? (started < 1e12 ? started * 1000 : started) : Date.parse(started || "");
  const agent = me?.agent?.name ?? me?.agent?.display_name ?? me?.character?.name ?? me?.agent_name;
  const map = meta?.map?.name ?? meta?.map_name ?? "Unknown";
  const queue = meta?.queue?.name ?? meta?.queue?.id ?? meta?.mode ?? "Unknown";
  const details = extractDetails(m, played, teamId);
  const weapons = extractWeapons(m, me);
  const server = String(meta.cluster || "").trim();
  const play = extractRounds(m, me, teamId);
  const timeline = extractTimeline(m, teamId, details);
  return {
    id: String(meta.match_id ?? meta.id),
    date: Number.isFinite(startedMs) ? new Date(startedMs).toISOString().slice(0, 10) : (String(started || "").slice(0, 10) || today()),
    startedAt: Number.isFinite(startedMs) ? startedMs : null,
    mode: String(queue), map: String(map), agent: String(agent || "Unknown"),
    roundsWon: Number.isFinite(won) ? won : 0,
    roundsLost: Number.isFinite(lost) ? lost : 0,
    kills, deaths, assists,
    acs: played > 0 ? Math.round(score / played) : Math.round(score),
    result,
    ...(details ? { details } : {}),
    ...(server ? { server } : {}),
    ...(weapons ? { weapons } : {}),
    ...(timeline ? { timeline, mapLocationsSaved: true } : {}),
    ...(play || {})
  };
}


async function fetchMmr(name, tag, region, force = false, maxAge = FRESH_MS) {
  return cached(`mmr:${lower(name)}#${lower(tag)}`, force ? 0 : maxAge, async () => {
    const json = await api(`/valorant/v3/mmr/${encodeURIComponent(region)}/pc/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`);
    const data = (json && json.data) || {};
    return { current: data.current, peak: data.peak }; // only what the app uses, to keep the saved copy small
  });
}

const MAX_SHIELDS = 2;
const SHIELD_PATH = "M12 3l7 2.6v5.6c0 4.4-2.9 7.6-7 9.8-4.1-2.2-7-5.4-7-9.8V5.6z";

// How far through the current rank you are. Immortal and Radiant have no fixed 100 RR steps, so they show no bar.
function renderRankProgress(current) {
  const idx = current ? rankIndex(current.tier?.name) : null;
  const rr = Number(current?.rr);
  $("rank-progress").hidden = idx === null || idx >= 21 || !Number.isFinite(rr);
  if ($("rank-progress").hidden) return;
  $("rank-fill").style.width = `${Math.min(100, Math.max(0, rr))}%`;
  $("rank-next").textContent = `${Math.max(0, 100 - rr)} RR to ${rankNameAt(idx + 1)}`;
}

// The shields used since you entered this tier, counted from the saved rank history: { left, used: [times] }.
// Only a loss that starts at 0 RR uses one; falling to 0 RR doesn't. Returns null when a game may be missing.
function countShields(current) {
  const [newest] = rrHistory;
  if (!newest || newest.tier !== current.tier?.name || newest.rr !== Number(current.rr)) return null;
  const now = rankIndex(newest.tier);
  const used = [];
  for (let i = 0; i < rrHistory.length - 1; i++) {
    const game = rrHistory[i], before = rrHistory[i + 1];
    const from = rankIndex(before.tier);
    if (from === null) return null;
    if (from !== now) { // the game that brought you into this tier, with two fresh shields
      const entered = from === now - 1 ? game.change > 0 && before.rr + game.change >= 100
        : from === now + 1 && game.change < 0 && before.rr + game.change <= 0;
      return entered ? { left: Math.max(0, MAX_SHIELDS - used.length), used } : null;
    }
    const sum = before.rr + game.change;
    if (sum !== game.rr && !(sum < 0 && game.rr === 0)) return null; // the numbers don't connect
    if (before.rr === 0 && game.rr === 0) {
      const result = matches.find((m) => String(m.id) === game.id)?.result;
      if (game.change < 0 || result === "loss") used.push(game.time);
      else if (result !== "draw") return null; // no RR change, and the match isn't saved: a draw or a shielded loss
    }
  }
  return null;
}

// Rank shields exist only in the first tier of a rank, and are used one at a time by losing at 0 RR.
let shieldRank = null; // the rank last shown, so the count can be checked again once the rank history arrives

function renderShields(current) {
  shieldRank = current;
  const box = $("rank-shields");
  box.replaceChildren();
  const idx = current ? rankIndex(current.tier?.name) : null;
  box.hidden = idx === null || idx === 0 || idx === 24; // unranked, Iron 1 (nothing below) and Radiant (no shields)
  if (box.hidden) return;
  const atZero = Number(current.rr) === 0;
  if (idx % 3 !== 0) {
    box.append(el("small", atZero ? "r-loss" : "", atZero ? "No rank protection. The next loss deranks you." : "No rank protection in this tier"));
    return;
  }
  // The data source always sends a number, so its 0 can also mean "unknown". It only counts when the rank history agrees.
  const raw = current.rank_protection_shields;
  const counted = countShields(current);
  const reported = Number.isInteger(raw) && raw > 0 ? Math.min(MAX_SHIELDS, raw) : null;
  const left = reported ?? counted?.left ?? null;
  if (left === null) {
    box.append(el("small", "", "Shields left: not confirmed. See Rank Details in Valorant."));
    return;
  }
  const row = el("span", "shield-row");
  const icons = el("span", "shield-icons");
  icons.innerHTML = Array.from({ length: MAX_SHIELDS }, (_, i) => `<svg class="shield${i < left ? " on" : ""}" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="${SHIELD_PATH}"/></svg>`).join("");
  row.append(icons, el("b", "", `${left} of ${MAX_SHIELDS} shields left`));
  const note = left === 0
    ? (atZero ? "The next loss deranks you." : "A loss at 0 RR deranks you.")
    : (atZero ? "The next loss uses one." : "A loss at 0 RR uses one.");
  box.append(row, el("small", left === 0 && atZero ? "r-loss" : "", note));
  if (counted?.used.length && counted.left === left) {
    const days = counted.used.slice(0, MAX_SHIELDS).reverse().map((t) => shortDate(localDay(t)));
    box.append(el("small", "", `Used ${[...new Set(days)].join(" and ")}.`));
  }
}

async function fetchRankStats(force = false, maxAge = FRESH_MS) {
  const owner = account;
  setDataState("rank", "loading");
  const currentNode = $("rank-current");
  const peakNode = $("rank-peak");
  const rrNode = $("rank-rr");
  $("rank-panel").classList.add("rank-loading");
  $("rank-current-icon").replaceChildren();
  $("rank-peak-icon").replaceChildren();
  currentNode.textContent = "Loading…";
  peakNode.textContent = "Loading…";
  rrNode.textContent = "—";
  renderShields(null);
  $("rank-current-season").textContent = "";
  $("rank-peak-season").textContent = "";
  renderRankProgress(null);
  $("rank-rr-note").textContent = "Ranked rating";
  try {
    const cachedRank = savedCopy(`mmr:${lower(owner.name)}#${lower(owner.tag)}`);
    const data = !force && cachedRank?.v && Date.now() - cachedRank.t < maxAge
      ? cachedRank.v
      : await fetchMmr(owner.name, owner.tag, await resolveProfileRegion(owner), force, maxAge);
    if (account !== owner) return false;
    const snapshot = savedCopy(`mmr:${lower(owner.name)}#${lower(owner.tag)}`);
    if (snapshot?.t) markFetched("rank", snapshot.t);
    setDataState("rank", "success");
    const current = data.current || {};
    const peak = data.peak || {};
    const currentTier = current.tier?.name || current.tier?.name_short || "Unranked / unavailable";
    const peakTier = peak.tier?.name || peak.tier?.name_short || "Unavailable";
    currentNode.textContent = currentTier;
    peakNode.textContent = peakTier;
    $("rank-current-icon").replaceChildren(rankBadge(currentTier, 52));
    $("rank-peak-icon").replaceChildren(rankBadge(peakTier, 20));
    rrNode.textContent = Number.isFinite(Number(current.rr)) ? String(current.rr) : "—";
    renderShields(current);
    renderRankProgress(current);
    const idx = rankIndex(currentTier);
    rankNow = idx === null ? null : { name: currentTier, rr: Number(current.rr) || 0, score: idx * 100 + (Number(current.rr) || 0) };
    if (peak.season?.short || peak.season?.id) {
      $("rank-peak-season").textContent = String(peak.season.short || peak.season.id).replace(/^e(\d+)a(\d+)$/i, "Episode $1, act $2");
    }
    if (Number.isFinite(Number(current.last_change))) {
      const change = Number(current.last_change);
      $("rank-rr-note").textContent = `Last match: ${change > 0 ? "+" : ""}${change} RR`;
    }
  } catch (err) {
    if (account !== owner) return false;
    setDataState("rank", "error", err.message);
    currentNode.textContent = "Unavailable";
    $("rank-current-icon").replaceChildren();
    $("rank-peak-icon").replaceChildren();
    peakNode.textContent = "Unavailable";
    rrNode.textContent = "—";
    $("rank-current-season").textContent = "Could not load competitive rank";
    $("rank-peak-season").textContent = "";
    $("rank-rr-note").textContent = "Could not load RR";
    rankNow = null;
    console.warn("Could not fetch Valorant rank stats:", err);
  } finally {
    if (account !== owner) return false;
    $("rank-panel").classList.remove("rank-loading");
    renderGoal();
  }
}

let syncing = false;

const PAGE_SIZE = 10;
const MAX_LOOKBACK = 50; // more pages than this runs out the HenrikDev quota
const PAGE_GAP = 2500; // stays under HenrikDev's 30 requests a minute while loading a whole act
const seasonOf = (m) => m?.metadata?.season?.short || m?.metadata?.season?.id || null;
const matchIdOf = (m) => String(m?.metadata?.match_id ?? m?.metadata?.id ?? m?.meta?.id ?? "");

// Pages back until the current act ends or MAX_LOOKBACK matches are checked. Once done, later syncs stop at the first saved match.
async function fetchActMatches(known) {
  const base = `/valorant/v4/matches/${encodeURIComponent(account.region)}/pc/${encodeURIComponent(account.name)}/${encodeURIComponent(account.tag)}`;
  const doneKey = "act:pc";
  const who = account;
  const rows = [];
  let act = null;
  for (let start = 0; start < MAX_LOOKBACK; start += PAGE_SIZE) {
    if (start) await new Promise((resolve) => setTimeout(resolve, PAGE_GAP));
    if (account !== who) return rows;
    let page;
    try {
      page = (await api(`${base}?size=${PAGE_SIZE}${start ? `&start=${start}` : ""}`)).data;
    } catch (e) {
      if (start === 0) throw e;
      return rows; // keep what arrived; the act is finished on a later sync
    }
    page = Array.isArray(page) ? page : [];
    act = act || seasonOf(page[0]);
    const inAct = page.filter((m) => seasonOf(m) === act);
    rows.push(...inAct);
    if (start) setStatus(`Loading your last ${MAX_LOOKBACK} matches in this act… ${rows.length} so far.`);
    if (!act) return rows;
    if (page.length < PAGE_SIZE || inAct.length < page.length) break;
    if (fetchedTimes()[doneKey] === act && inAct.some((m) => known.has(matchIdOf(m)))) break;
  }
  store.set(fetchedKey(), JSON.stringify({ ...fetchedTimes(), [doneKey]: act }));
  return rows;
}

// Gives a tap on Fetch latest visible feedback even when the data is fresh and no request is needed.
function spinBriefly(ms = 700) {
  const button = $("sync");
  button.classList.add("is-loading");
  setTimeout(() => { if (!syncing) button.classList.remove("is-loading"); }, ms);
}

// One mmr request instead of a full match sync.
async function refreshRank() {
  const button = $("rank-refresh");
  if (syncing || button.disabled || !account) return;
  const age = Date.now() - lastFetched("rank");
  if (age < COOLDOWN_MS) {
    button.classList.add("is-loading");
    setTimeout(() => button.classList.remove("is-loading"), 700);
    setStatus(`Rank is up to date. Last fetched ${ago(age)}. You can refresh it again in a minute.`);
    return;
  }
  button.disabled = true;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
  setStatus("Fetching your rank from HenrikDev…");
  const owner = account;
  try {
    await fetchRankStats(true);
    if (account !== owner) return;
    if (owner.region) await fetchRrHistory(true);
    if (account !== owner) return;
    render();
    const failed = $("rank-current").textContent === "Unavailable";
    const rrFailed = dataStates.get(freshnessOwner() + ":rr")?.state === "error";
    setStatus(failed ? "Could not load your rank."
      : rrFailed ? "Rank updated, but RR history could not be refreshed."
        : "Current rank, peak rank and RR updated.", failed || rrFailed);
  } finally {
    button.disabled = false;
    button.classList.remove("is-loading");
    button.setAttribute("aria-busy", "false");
  }
}

async function syncMatches(manual = true) {
  if (syncing || !matchesReady) return;
  const age = Date.now() - lastFetched("matches");
  if (age < (manual ? COOLDOWN_MS : FRESH_MS)) {
    if (manual) spinBriefly();
    setStatus(`Up to date. Last fetched ${ago(age)}, ${matches.length} matches saved.${manual ? " You can fetch again in a minute." : ""}`);
    return;
  }
  syncing = true;
  const button = $("sync");
  button.disabled = true;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
  setStatus("Fetching recent matches from HenrikDev…");
  $("app").classList.toggle("loading", !matches.length);
  let newRanked = false;
  const syncOwner = account;
  setDataState("matches", "loading");
  try {
    await resolveProfileRegion(syncOwner);
    if (account !== syncOwner) return;
    const who = syncOwner;
    const rows = await fetchActMatches(new Set(matches.map((m) => String(m.id))));
    if (account !== who) return; // another profile was opened meanwhile
    if (!rows.length) {
      markFetched("matches");
      setDataState("matches", "success");
      setStatus("The API responded, but returned no matches for this Riot ID. Check the region and whether match history is available.", true);
      return;
    }
    const parsed = rows.map((m) => parseMatch(m)).filter(Boolean);
    if (!parsed.length) {
      const shape = Object.keys(rows[0] || {}).join(", ") || "empty object";
      throw new Error(`HenrikDev returned ${rows.length} match(es), but this app couldn't map the response fields (top-level fields: ${shape}). The API response schema may have changed.`);
    }
    const existing = new Map(matches.map(m => [String(m.id), m]));
    let added = 0;
    parsed.forEach(m => {
      if (!existing.has(String(m.id))) {
        added++;
        if (/compet/i.test(m.mode)) newRanked = true;
      }
      existing.set(String(m.id), m);
    });
    matches = sortMatches([...existing.values()]);
    markFetched("matches");
    setDataState("matches", "success");
    saveMatches();
    render();
    setStatus(added
      ? `Fetched ${parsed.length} match(es); added ${added} new. ${matches.length} total saved.`
      : `No new matches since the last fetch. ${matches.length} total saved.`);
  } catch (e) {
    if (account === syncOwner) setDataState("matches", "error", e.message || "Match refresh failed.");
    if (account === syncOwner) setStatus(e.message || "Fetch failed. Check the Riot ID.", true);
  } finally {
    // Rank and RR only change after a ranked match, so the saved copies are reused (up to a day) unless one was just added.
    if (account === syncOwner && account.region) {
      await fetchRankStats(newRanked, DAY);
      if (account === syncOwner) await fetchRrHistory(manual || newRanked, DAY);
      if (newRanked) render();
    }
    syncing = false;
    $("app").classList.remove("loading");
    button.disabled = false;
    button.classList.remove("is-loading");
    button.setAttribute("aria-busy", "false");
  }
}

/* ---------- Favorite Riot IDs ---------- */
function getFavorites() {
  try {
    const list = JSON.parse(store.get(KEY_FAVORITES) || "[]");
    return Array.isArray(list) ? list.filter(x => x && x.name && x.tag) : [];
  } catch (_) { return []; }
}
function isFavorite(acc = account) {
  if (!acc) return false;
  return getFavorites().some(f => sameId(f, acc));
}
function updateFavoriteButton() {
  const button = $("favorite-current");
  if (!button || !account) return;
  const active = isFavorite();
  button.setAttribute("aria-pressed", String(active));
  button.setAttribute("aria-label", active ? "Remove from favorites" : "Add to favorites");
  button.title = active ? "Remove from favorites" : "Add to favorites";
}
function toggleFavorite(acc) {
  const was = isFavorite(acc);
  let favorites = getFavorites();
  if (was) favorites = favorites.filter(f => !sameId(f, acc));
  else favorites.push({ name: acc.name, tag: acc.tag, region: acc.region || null });
  store.set(KEY_FAVORITES, JSON.stringify(favorites));
  updateFavoriteButton();
  renderFavorites();
  setStatus(was ? "Removed from favorites." : `Added ${acc.name}#${acc.tag} to favorites.`);
}
function toggleCurrentFavorite() {
  if (account) toggleFavorite(account);
}
function renderFavorites() {
  renderCmpFavorites();
  if (activeTab === "friends") onFriendsTab();
  const favorites = getFavorites();
  renderRecentProfiles(favorites);
  const panel = $("favorites-panel");
  const welcomeList = $("favorites-list");
  if (panel && welcomeList) {
    welcomeList.replaceChildren();
    panel.hidden = favorites.length === 0;
    favorites.forEach(f => {
      const button = el("button", "chip", `★ ${f.name}#${f.tag}`);
      button.type = "button";
      button.addEventListener("click", () => openAccount({ ...f }));
      welcomeList.append(button);
    });
  }
  const switchList = $("favorites-switch-list");
  if (switchList) {
    switchList.replaceChildren();
    favorites.forEach(f => {
      const current = !!account && sameId(account, f);
      const button = el("button", "menu-item");
      button.type = "button";
      button.setAttribute("aria-current", String(current));
      button.append(el("span", "", `★ ${f.name}#${f.tag}`));
      if (current) button.append(el("small", "", "CURRENT"));
      button.addEventListener("click", () => {
        closeAccountMenu();
        openAccount({ ...f });
      });
      switchList.append(button);
    });
  }
} 
function closeAccountMenu() {
  const menu = $("account-menu");
  const trigger = $("change");
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

/* ---------- Events ---------- */

/* ---------- Tabs ---------- */

const TABS = ["overview", "matches", "performance", "friends", "store"];

let activeTab = null;

const PERFORMANCE_VIEWS = ["maps", "combat", "team", "trends"];

function showPerformance(view) {
  if (!PERFORMANCE_VIEWS.includes(view)) view = "maps"; // "breakdown" from older versions opens the first view
  for (const name of PERFORMANCE_VIEWS) {
    $("performance-" + name).setAttribute("aria-pressed", String(name === view));
    $("performance-" + name + "-content").hidden = name !== view;
  }
  store.set("vt:performance-view", view);
}

for (const view of PERFORMANCE_VIEWS) {
  $("performance-" + view).addEventListener("click", () => showPerformance(view));
}

function showTab(name, focus = false) {
  if (name === "stats" || name === "progress") {
    showPerformance(name === "progress" ? "trends" : "maps");
    name = "performance";
  }
  if (name === "compare") {
    $("friends-compare").open = true;
    name = "friends";
  }
  if (!TABS.includes(name)) name = "overview";
  const dir = activeTab === null || activeTab === name ? "" : TABS.indexOf(name) > TABS.indexOf(activeTab) ? "from-right" : "from-left";
  activeTab = name;
  if (dir) window.scrollTo({ top: 0 });
  TABS.forEach((t) => {
    const on = t === name;
    const panel = $("tab-" + t);
    panel.hidden = !on;
    panel.classList.remove("from-left", "from-right");
    if (on && dir) panel.classList.add(dir);
    const button = $("tabbtn-" + t);
    button.setAttribute("aria-selected", String(on));
    button.tabIndex = on ? 0 : -1;
    if (on && focus) button.focus();
  });
  store.set(KEY_TAB, name);
  $("page-title").textContent = $("tabbtn-" + name).textContent.trim();
  if (name === "overview" && account && matchesReady) renderReturn(scope());
  if (name === "friends") onFriendsTab();
  if (name === "performance") showPerformance(store.get("vt:performance-view") || "maps");
  if (shopTimer) { clearInterval(shopTimer); shopTimer = null; }
  $("mode-filter").parentElement.hidden = name === "store" || name === "friends"; // neither uses the game mode
  $("period-filter").parentElement.hidden = name !== "overview" && name !== "performance"; // Matches has its own date filters
  if (name === "store") onStoreTab();
}

// Phones: pull down at the top of the page to fetch the latest matches, like other apps.
function bindPull() {
  const pull = $("pull");
  let from = null, dy = 0;
  const reset = () => { from = null; dy = 0; pull.classList.remove("ready"); pull.style.setProperty("--pull", "0px"); };
  document.addEventListener("touchstart", (e) => {
    const free = e.touches.length === 1 && window.scrollY <= 0 && !$("app").hidden && !document.querySelector("dialog[open]") && !e.target.closest(".menu, input, select, textarea");
    from = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!from) return;
    const dx = e.touches[0].clientX - from.x;
    dy = e.touches[0].clientY - from.y;
    if (dy < 0 || Math.abs(dx) > dy || window.scrollY > 0) { dy = 0; pull.style.setProperty("--pull", "0px"); return; }
    pull.style.setProperty("--pull", `${Math.min(84, dy * 0.45)}px`);
    pull.classList.toggle("ready", dy > 130);
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (from && dy > 130 && !$("sync").disabled) $("sync").click();
    reset();
  }, { passive: true });
  document.addEventListener("touchcancel", reset, { passive: true });
}

function bindTabs() {
  const bar = document.querySelector(".tabs");
  bar.addEventListener("click", (e) => {
    const button = e.target.closest("[data-tab]");
    if (button) showTab(button.dataset.tab);
  });
  bar.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(document.activeElement.dataset.tab);
    const next = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (i < 0 || next === undefined) return;
    e.preventDefault();
    showTab(TABS[next], true);
  });

  // Swipe left or right anywhere on the page to move between tabs.
  // Ignored on sideways-scrolling areas, form fields, open menus or dialogs, and the welcome screen.
  let start = null;
  let last = null;
  const canSwipeFrom = (target) => {
    if (!target || target.closest("input, select, textarea, .menu")) return false;
    if ($("app").hidden || document.querySelector("dialog[open]")) return false;
    for (let node = target; node && node !== document.body; node = node.parentElement) {
      const overflowX = getComputedStyle(node).overflowX;
      if ((overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) return false;
    }
    return true;
  };
  const finishSwipe = (x, y) => {
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    start = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return; // too short or mostly vertical
    const next = TABS.indexOf(activeTab) + (dx < 0 ? 1 : -1);
    if (next >= 0 && next < TABS.length) showTab(TABS[next]);
  };
  document.addEventListener("touchstart", (e) => {
    start = e.touches.length === 1 && canSwipeFrom(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    last = start;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (start && e.touches.length === 1) last = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  document.addEventListener("touchend", (e) => finishSwipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY), { passive: true });
  document.addEventListener("touchcancel", () => { if (last) finishSwipe(last.x, last.y); start = null; }, { passive: true });
}

function bindEvents() {
  bindTabs();
  bindMatchDetail();
  bindHelp();
  bindUpdates();
  bindInsights();
  $("back-link").addEventListener("click", () => {
    const home = previousAccount;
    setPrevious(null);
    openAccount({ ...home });
  });
  document.querySelector(".brand").addEventListener("click", (e) => {
    if ($("back-link").hidden) return;
    e.preventDefault();
    showTab("overview");
    $("back-link").click();
  });
  $("theme-toggle").addEventListener("click", () => {
    store.set(KEY_THEME, document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    applyTheme();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  bindPull();
  $("account-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const acc = parseRiotId($("riot-name").value, $("riot-tag").value);
    if (!acc) {
      $("welcome-error").textContent = ID_ERROR;
      return;
    }
    $("welcome-error").textContent = "";
    openAccount(acc);
  });

  $("change").addEventListener("click", () => {
    const menu = $("account-menu");
    const trigger = $("change");
    const open = menu.hidden;
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) renderFavorites();
  });
  $("switch-account-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const next = parseRiotId($("switch-riot-name").value, $("switch-riot-tag").value);
    if (!next) {
      $("switch-error").textContent = ID_ERROR;
      return;
    }
    const favorites = getFavorites();
    if (!favorites.some(f => sameId(f, next))) {
      favorites.push(next);
      store.set(KEY_FAVORITES, JSON.stringify(favorites));
    }
    $("switch-error").textContent = "";
    $("switch-riot-name").value = "";
    $("switch-riot-tag").value = "";
    closeAccountMenu();
    openAccount(next);
  });

  $("favorite-current").addEventListener("click", toggleCurrentFavorite);
  $("sync").addEventListener("click", () => syncMatches(true));
  $("rank-refresh").addEventListener("click", refreshRank);
  $("mode-filter").addEventListener("change", () => { modeChosen = true; logPage = 0; render(); });

  $("export").addEventListener("click", exportData);
  $("backup-now").addEventListener("click", exportData);
  $("backup-later").addEventListener("click", () => {
    store.set(KEY_SNOOZE, String(Date.now() + 7 * DAY));
    renderBackupNote();
  });

  $("import").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file || !matchesReady) return;
    try {
      const data = JSON.parse(await file.text());
      const incoming = Array.isArray(data) ? data : data.matches;
      if (!Array.isArray(incoming)) throw new Error("No matches");
      const ids = new Set(matches.map((m) => m.id));
      let added = 0;
      incoming.forEach((m) => {
        if (isValidMatch(m) && !ids.has(m.id)) { matches.push(normalizeMatch(m)); ids.add(m.id); added++; }
      });
      if (Array.isArray(data.rr) && lower(data.account) === lower(account.name + "#" + account.tag)) {
        mergeRr(data.rr.filter((h) => h && typeof h.id === "string" && Number.isFinite(h.time)));
      }
      matches = sortMatches(matches);
      saveMatches();
      render();
      setStatus(`Imported ${added} new matches.`);
    } catch (err) {
      setStatus("That file isn't a valid match export.", true);
    }
    e.target.value = "";
  });

  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAccountMenu(); });
  document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".account-switcher");
    if (wrap && !wrap.contains(e.target)) closeAccountMenu();
  });
 }

function exportData() {
  const data = { account: account.name + "#" + account.tag, exportedAt: new Date().toISOString(), matches, rr: rrHistory };
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  link.href = url;
  link.download = `valorant-${lower(account.name)}-${today()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  store.set(KEY_BACKUP, String(Date.now()));
  renderBackupNote();
  setStatus(`Exported ${matches.length} matches.`);
}

function renderBackupNote() {
  const last = Number(store.get(KEY_BACKUP)) || 0;
  $("backup-info").textContent = last ? `Last backup: ${ago(Date.now() - last)}` : "No backup yet.";
  const due = matches.length >= 10 && Date.now() - last > 14 * DAY && Date.now() > (Number(store.get(KEY_SNOOZE)) || 0);
  $("backup-note").hidden = !due;
}

function isValidMatch(m) {
  return m && typeof m.id === "string" && typeof m.map === "string" && typeof m.agent === "string" &&
    ["win", "loss", "draw"].includes(m.result) &&
    ["kills", "deaths", "assists", "acs", "roundsWon", "roundsLost"].every((k) => Number.isFinite(m[k]));
}

/* ---------- Stats ---------- */

function summarize(list) {
  const n = list.length;
  const wins = list.filter((m) => m.result === "win").length;
  const losses = list.filter((m) => m.result === "loss").length;
  const draws = list.filter((m) => m.result === "draw").length;
  const kills = sum(list, "kills");
  const deaths = sum(list, "deaths");
  return { n, wins, losses, draws, winRate: n ? wins / n : 0, kd: deaths ? kills / deaths : kills, acs: n ? sum(list, "acs") / n : 0 };
}

function groupBy(key, list) {
  const groups = {};
  list.forEach((m) => (groups[m[key]] = groups[m[key]] || []).push(m));
  return Object.entries(groups)
    .map(([name, list]) => ({ name, ...summarize(list) }))
    .sort((a, b) => b.n - a.n || b.winRate - a.winRate);
}

function matchTime(m) {
  if (Number.isFinite(Number(m.startedAt)) && Number(m.startedAt) > 0) return Number(m.startedAt);
  const parsed = Date.parse(String(m.date || "") + "T12:00:00");
  return Number.isFinite(parsed) ? parsed : 0;
}
function sortMatches(list) {
  return [...list].sort((a, b) => matchTime(b) - matchTime(a) || String(b.id).localeCompare(String(a.id)));
}
const byDate = () => sortMatches(matches);

/* ---------- Rendering ---------- */

function render() {
  renderModeFilter();
  renderMatchFilterOptions();
  renderFreshness();
  const all = scope();
  renderPeriod();
  const view = inPeriod(all);
  renderPeriodEmpty(all.length > 0 && !view.length);
  const s = summarize(view);
  $("s-matches").textContent = s.n;
  $("s-matches").nextElementSibling.textContent = periodChoice() === "all" ? "Saved matches" : `Matches${periodPhrase()}`;
  const recentCount = $("s-matches-31");
  if (recentCount) {
    const now = Date.now();
    const cutoff = now - 31 * DAY;
    const total = view.filter((match) => {
      const playedAt = matchTime(match);
      return playedAt >= cutoff && playedAt <= now;
    }).length;
    // With a period chosen, say so when the saved history doesn't reach back that far.
    const oldest = all[all.length - 1];
    const short = oldest && matchTime(oldest) - periodStart() > 2 * DAY;
    recentCount.textContent = periodChoice() === "all" ? `${total} in the last 31 days` : short ? `Your saved matches start ${shortDate(oldest.date)}` : "";
  }
  $("s-record").textContent = `${s.wins} – ${s.losses}${s.draws ? ` – ${s.draws}` : ""}`;
  $("s-record").nextElementSibling.textContent = s.draws ? "Wins – losses – draws" : "Wins and losses";
  $("s-kd").textContent = s.kd.toFixed(2);
  $("s-acs").textContent = Math.round(s.acs);
  $("ring-pct").textContent = pct(s.winRate);
  $("ring").style.strokeDasharray = `${(RING * s.winRate).toFixed(1)} ${RING.toFixed(1)}`;
  $("ring").style.opacity = s.n ? 1 : 0;

  renderStrip(view);
  renderBreakdown("by-agent", "agent", view);
  renderBreakdown("by-map", "map", view);
  renderLog(all);
  renderInsights(all);
  renderReturn(all);
  renderAdvice(view);
  if ($("focus").open) renderFocus();
  renderBackupNote();
  renderBackLink();
  renderCmpFavorites();
}

function renderStrip(list) {
  const strip = $("strip");
  strip.replaceChildren();
  list.slice(0, 20).reverse().forEach((m) => {
    const kd = m.deaths ? m.kills / m.deaths : m.kills;
    const tick = el("div", "tick " + m.result);
    tick.style.height = Math.round(20 + Math.min(kd, 2.5) * 25) + "px";
    tick.title = `${m.date}: ${m.result} on ${m.map} as ${m.agent} (${m.kills}/${m.deaths}/${m.assists})`;
    strip.append(tick);
  });
}

function breakdownRow(name, sub, rate, onOpen) {
  const row = el(onOpen ? "button" : "div", "brow" + (onOpen ? " opens" : ""));
  if (onOpen) { row.type = "button"; row.addEventListener("click", onOpen); }
  const label = el("span", "", name);
  label.append(el("small", "", sub));
  const bar = el("div", "bar");
  const fill = el("div", "fill");
  fill.style.width = pct(rate);
  bar.append(fill);
  row.append(label, bar, el("span", "bpct", pct(rate)));
  return row;
}

function renderBreakdown(id, key, list) {
  const box = $(id);
  box.replaceChildren();
  const rows = groupBy(key, list);
  if (!rows.length) {
    box.append(el("p", "empty", "No matches yet."));
    return;
  }
  rows.forEach((r) => box.append(breakdownRow(r.name, `${r.n} ${r.n === 1 ? "game" : "games"} · K/D ${r.kd.toFixed(2)}`, r.winRate, () => openFocus(key, r.name))));
}

function renderModeFilter() {
  const filter = $("mode-filter");
  const modes = [...new Set(matches.map((m) => String(m.mode || "Unknown")))].sort((a, b) => a.localeCompare(b));
  const selectedMode = modeChosen ? (filter.value || "all") : (modes.includes("Competitive") ? "Competitive" : "all");
  const options = [{ value: "all", label: "All game modes" }, ...modes.map((mode) => ({ value: mode, label: mode }))];
  filter.replaceChildren(...options.map(({ value, label }) => {
    const option = el("option", "", label);
    option.value = value;
    return option;
  }));
  filter.value = options.some((option) => option.value === selectedMode) ? selectedMode : "all";
}

// Matches in the selected game mode, newest first. Every tab reads from this.
function scope() {
  const mode = $("mode-filter").value;
  return byDate().filter((m) => mode === "all" || String(m.mode || "Unknown") === mode);
}

// RR belongs to an exact competitive match, never a date or its win/loss result.
function matchRr(m) {
  if (!/compet/i.test(m.mode)) return null;
  const entry = rrHistory.find((h) => String(h.id) === String(m.id));
  return Number.isFinite(entry?.change) ? entry.change : null;
}

// The rank a competitive match left you at, and whether that match moved you up or down a rank.
// Without saved rank history, falls back to the rank shown in the match itself, where a move can't be known.
function matchRank(m) {
  if (!/compet/i.test(m.mode)) return null;
  const at = rrHistory.findIndex((h) => String(h.id) === String(m.id));
  const before = m.details?.players.find(isMine)?.tier || "";
  if (at < 0 || rankIndex(rrHistory[at].tier) === null) {
    return rankIndex(before) === null ? null : { tier: before, rr: null, move: "" };
  }
  const { tier, rr, change } = rrHistory[at];
  const now = rankIndex(tier);
  const previous = rrHistory[at + 1];
  const last = previous ? rankIndex(previous.tier) : null;
  const start = rankIndex(before);
  let move = "";
  if (change > 0) {
    // The history can have gaps, so an older entry only counts when its RR plus this win really crosses into the next rank.
    const crossed = last !== null && last < now && previous.rr + change >= 100;
    if (crossed || (start !== null && start < now) || (now > 0 && now <= 21 && rr < change)) move = "up";
  } else if (change < 0) {
    const dropped = last !== null && last > now && previous.rr + change <= 0;
    if (dropped || (start !== null && start > now)) move = "down";
  }
  return { tier, rr, move };
}

function rankMoveEl(move) {
  const tag = el("span", `rank-move ${move}`);
  tag.innerHTML = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="${move === "up" ? "M2 8l4-4 4 4" : "M2 4l4 4 4-4"}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  tag.append(document.createTextNode(move === "up" ? "Rank up" : "Rank down"));
  return tag;
}

function matchRankEl(rank) {
  const box = el("span", "match-rank");
  if (!rank) { box.append(el("span", "muted", "—")); return box; }
  const text = el("span", "match-rank-text");
  text.append(el("span", "", rank.tier));
  if (rank.move) text.append(rankMoveEl(rank.move));
  box.append(rankBadge(rank.tier, 20), text);
  box.title = rank.rr === null ? `${rank.tier} in this match` : `${rank.tier}, ${rank.rr} RR after this match`;
  return box;
}

function rrLabel(change) {
  return change === null ? "—" : `${change > 0 ? "+" : ""}${change} RR`;
}

function rrClass(change) {
  return change === null ? "muted" : change > 0 ? "r-win" : change < 0 ? "r-loss" : "r-draw";
}

const clockTime = (m) => (m.startedAt ? new Date(matchTime(m)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");

function dayName(date) {
  const today = localDay(Date.now());
  if (date === today) return "Today";
  if (date === localDay(Date.now() - DAY)) return "Yesterday";
  const d = new Date(date + "T12:00:00");
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${shortDate(date)}`;
}

// Heading above each day's matches: the record and the RR won or lost that day.
function dayRow(date, list) {
  const tr = el("tr", "day-row");
  const th = el("th");
  th.colSpan = 9;
  th.scope = "colgroup";
  const s = summarize(list);
  const changes = list.map(matchRr).filter(Number.isFinite);
  const net = changes.reduce((a, b) => a + b, 0);
  const box = el("span", "day-line");
  box.append(el("b", "", dayName(date)), el("span", "", `${s.wins} W · ${s.losses} L${s.draws ? ` · ${s.draws} D` : ""}`));
  if (changes.length) box.append(el("span", rrClass(net), rrLabel(net)));
  th.append(box);
  tr.append(th);
  return tr;
}

function renderLog(visibleMatches) {
  renderActiveMatchFilters();
  visibleMatches = filterMatchLog(visibleMatches);
  $("match-filter-note").textContent = matchFilters.since && matchFilters.until && matchFilters.since > matchFilters.until
    ? "Choose an end date on or after the start date."
    : matchFilters.query.trim() ? "Player search covers matches with saved player details. Load Details for older matches to include their players." : "";
  const body = $("log");
  body.replaceChildren();
  $("log-empty").hidden = visibleMatches.length > 0;
  $("log-empty").textContent = matches.length ? "No matches match these filters. Try clearing filters or changing game mode." : "No matches yet. Fetch your latest to load match history.";
  const pages = Math.max(1, Math.ceil(visibleMatches.length / LOG_PAGE));
  logPage = Math.min(Math.max(0, logPage), pages - 1);
  const from = logPage * LOG_PAGE;
  const shown = visibleMatches.slice(from, from + LOG_PAGE);
  document.querySelectorAll("[data-pager]").forEach((pager) => {
    pager.hidden = pages <= 1;
    pager.querySelector("[data-page-label]").textContent = `Page ${logPage + 1} of ${pages}`;
    pager.querySelector('[data-step="-1"]').disabled = logPage === 0;
    pager.querySelector('[data-step="1"]').disabled = logPage >= pages - 1;
  });
  const mode = $("mode-filter").value;
  const label = `${visibleMatches.length}${mode === "all" ? "" : " " + mode} ${visibleMatches.length === 1 ? "match" : "matches"}`;
  $("log-count").textContent = matches.length
    ? `${label}${pages > 1 ? `, showing ${from + 1}–${from + shown.length}` : ""}`
    : "Your saved matches will appear here.";
  let day = "";
  shown.forEach((m) => {
    if (m.date !== day) {
      day = m.date;
      body.append(dayRow(day, visibleMatches.filter((x) => x.date === day)));
    }
    const tr = el("tr", "match-row match-" + m.result);
    const change = matchRr(m);
    const kd = m.deaths ? m.kills / m.deaths : m.kills;
    [
      ["Map / Agent", m.map, "match-location"],
      ["Result", m.result[0].toUpperCase() + m.result.slice(1), "r-" + m.result],
      ["RR", rrLabel(change), rrClass(change)],
      ["Rank", ""],
      ["Score", `${m.roundsWon} – ${m.roundsLost}`],
      ["K / D / A", `${m.kills} / ${m.deaths} / ${m.assists}`],
      ["K/D", kd.toFixed(2)], ["ACS", m.acs],
    ].forEach(([label, value, cls]) => {
      const td = el("td", cls || "", String(value ?? ""));
      if (label === "Map / Agent") td.append(el("small", "muted", [m.agent, clockTime(m), mode === "all" ? m.mode : ""].filter(Boolean).join(" · ")));
      if (label === "Rank") td.append(matchRankEl(matchRank(m)));
      td.dataset.label = label;
      tr.append(td);
    });
    tr.dataset.match = m.id;
    const action = el("td", "row-action");
    const open = el("button", "quiet small", "Details");
    open.type = "button";
    open.dataset.match = m.id;
    open.setAttribute("aria-label", `Open details for the ${m.map} match on ${m.date}`);
    action.append(open);
    tr.append(action);
    body.append(tr);
  });
}

let modeChosen = false;
let previousAccount = null; // the profile you came from while looking at another player
let rankNow = null; // { name, rr, score } for the tracked account, set by fetchRankStats

/* ---------- Rank badges ---------- */

const RANK_TIERS = ["iron", "bronze", "silver", "gold", "platinum", "diamond", "ascendant", "immortal"];
const RANK_COLORS = { iron: "#6B6E70", bronze: "#9C6B3C", silver: "#A9B1B6", gold: "#D4A62F", platinum: "#3F9DAE", diamond: "#A07BD6", ascendant: "#3E9F6E", immortal: "#C5465F", radiant: "#E4C95A" };
const CHEVRON_Y = { 1: [32], 2: [27, 37], 3: [23, 32, 41] };
const STAR = "24,18 26.9,26 35.4,26.3 28.8,31.5 31.1,39.7 24,35 16.9,39.7 19.2,31.5 12.6,26.3 21.1,26";

function parseRank(name) {
  const m = String(name || "").trim().toLowerCase().match(/^(iron|bronze|silver|gold|platinum|diamond|ascendant|immortal|radiant)\s*(\d)?/);
  return m ? { tier: m[1], division: m[2] ? Number(m[2]) : 0 } : null;
}

function rankIndex(name) { // Iron 1 = 0 ... Immortal 3 = 23, Radiant = 24
  const r = parseRank(name);
  if (!r) return null;
  if (r.tier === "radiant") return 24;
  return RANK_TIERS.indexOf(r.tier) * 3 + Math.max(1, r.division) - 1;
}

function rankBadge(name, width = 44) {
  const r = parseRank(name);
  const color = r ? RANK_COLORS[r.tier] : "#B9B7AD";
  let inner;
  if (!r) inner = '<text x="24" y="37" text-anchor="middle" font-size="22" fill="#FBFAF6">?</text>';
  else if (r.tier === "radiant") inner = `<polygon points="${STAR}" fill="#FBFAF6"/>`;
  else inner = (CHEVRON_Y[r.division] || CHEVRON_Y[1]).map((y) =>
    `<path d="M15 ${y} L24 ${y - 8} L33 ${y}" fill="none" stroke="#FBFAF6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  const span = el("span", "rank-badge");
  span.innerHTML = `<svg viewBox="0 0 48 56" width="${width}" height="${Math.round(width * 56 / 48)}" role="img"><path d="M24 2 L44 10 V28 C44 40 35 49 24 54 C13 49 4 40 4 28 V10 Z" fill="${color}"/>${inner}</svg>`;
  span.firstChild.setAttribute("aria-label", name || "Unranked");
  return span;
}

/* ---------- Compare ranks (rough estimates) ---------- */


async function loadRank(name, tag, region) {
  const data = await fetchMmr(name, tag, region || await lookupRegion(name, tag));
  const cur = data.current || {};
  const tierName = (cur.tier && cur.tier.name) || "Unranked";
  const idx = rankIndex(tierName);
  const rr = Number(cur.rr) || 0;
  return { name, tag, tierName, rr, score: idx === null ? null : idx * 100 + rr };
}

function recentCompetitiveWinRate() {
  const list = byDate().filter((m) => lower(m.mode) === "competitive").slice(0, 20);
  return list.length >= 5 ? summarize(list).winRate : null;
}

function ladderEl(me, them) {
  const box = el("div", "cmp-ladder card");
  const stage = el("div", "ladder-stage");
  const track = el("div", "ladder-track");
  [...RANK_TIERS, "radiant"].forEach((t) => {
    const seg = el("span", "ladder-seg");
    seg.style.flexGrow = t === "radiant" ? 1 : 3;
    seg.style.background = RANK_COLORS[t];
    seg.title = t[0].toUpperCase() + t.slice(1);
    track.append(seg);
  });
  stage.append(track);
  const pos = (p) => Math.min(Math.max(p.score / 2500, 0), 1) * 100;
  const a = pos(me);
  const b = pos(them);
  if (Math.abs(a - b) > 0.3) {
    const span = el("div", "ladder-span");
    span.style.left = Math.min(a, b) + "%";
    span.style.width = Math.abs(a - b) + "%";
    stage.append(span);
  }
  // Markers sit above (you) and below (them) the track, so they never cover each other or any text.
  [["me", a], ["them", b]].forEach(([cls, left]) => {
    const mark = el("span", "ladder-mark " + cls);
    mark.style.left = left + "%";
    stage.append(mark);
  });
  const ends = el("div", "ladder-ends");
  ends.append(el("span", "", "Iron"), el("span", "", "Radiant"));
  const legend = el("div", "ladder-legend");
  [["me", me, "You"], ["them", them, them.name]].forEach(([cls, p, name]) => {
    const key = el("span", "ladder-key " + cls);
    key.append(el("i", "ladder-dot"), document.createTextNode(`${name} · ${p.tierName}, ${p.rr} RR`));
    legend.append(key);
  });
  box.append(stage, ends, legend);
  return box;
}

function playerPanel(p, label, ahead) {
  const card = el("div", "cmp-player card" + (ahead ? " ahead" : ""));
  card.append(
    rankBadge(p.score === null ? "" : p.tierName, 64),
    el("span", "cmp-label", ahead ? `${label} · ahead` : label),
    el("strong", "cmp-name", `${p.name}#${p.tag}`),
    el("span", "cmp-rank", p.score === null ? "Unranked" : p.tierName),
    el("span", "cmp-rr", p.score === null ? "No competitive rank" : `${p.rr} RR`)
  );
  return card;
}

function renderCompare(me, them) {
  const box = $("cmp-result");
  const ranked = me.score !== null && them.score !== null;
  const gap = ranked ? them.score - me.score : 0;
  const size = Math.abs(gap);

  const board = el("div", "cmp-board");
  board.append(playerPanel(me, "You", ranked && gap < 0), playerPanel(them, "Them", ranked && gap > 0));
  box.replaceChildren(board);
  if (!ranked) {
    box.append(el("p", "hint", "One of you has no competitive rank right now, so there is nothing to compare."));
    return;
  }

  const summary = el("div", "cmp-summary card");
  if (gap === 0) summary.append(el("b", "", "Even"), el("span", "", "You are at the same rating."));
  else summary.append(el("b", "", `≈ ${size} RR`), el("span", "", gap > 0 ? "They are ahead of you." : "You are ahead of them."));
  box.append(summary, ladderEl(me, them));
  if (gap === 0) return;

  const youTrail = gap > 0;
  box.append(catchupEl(
    youTrail ? "Your catch-up estimate" : "Their catch-up estimate",
    `Rough number of games ${youTrail ? "you need" : "they need"} to close the gap`,
    size,
    rateRows(youTrail),
    youTrail ? rrSwings() : typicalSwings() // your own history is only known for you
  ));
}

let cmpActive = "";

function renderCmpFavorites() {
  const box = $("cmp-favorites");
  box.replaceChildren();
  const others = account ? getFavorites().filter((f) => !sameId(f, account)) : [];
  if (!others.length) {
    box.append(el("p", "hint", "Favorite a player with ☆ and they appear here for one-tap comparison."));
    return;
  }
  box.append(el("p", "sub", "From your favorites"));
  const list = el("div", "chips");
  others.forEach((f) => {
    const chip = el("button", "chip", `${f.name}#${f.tag}`);
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(cmpActive === lower(f.name) + "#" + lower(f.tag)));
    chip.addEventListener("click", () => runCompare(f.name, f.tag, f.region));
    list.append(chip);
  });
  box.append(list);
}

async function runCompare(name, tag, region) {
  if (!account) return;
  $("friends-compare").open = true;
  cmpActive = lower(name) + "#" + lower(tag);
  renderCmpFavorites();
  $("cmp-error").textContent = "";
  const go = $("cmp-go");
  go.disabled = true;
  const loading = el("p", "hint");
  loading.append(el("span", "status-spinner"), document.createTextNode("Comparing…"));
  $("cmp-result").replaceChildren(loading);
  try {
    const [me, them] = await Promise.all([loadRank(account.name, account.tag, account.region), loadRank(name, tag, region)]);
    renderCompare(me, them);
  } catch (err) {
    $("cmp-result").replaceChildren();
    $("cmp-error").textContent = err.message || "Couldn't compare. Try again in a moment.";
  }
  go.disabled = false;
}

$("cmp-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const other = parseRiotId($("cmp-name").value, $("cmp-tag").value);
  if (!other) {
    $("cmp-error").textContent = ID_ERROR;
    return;
  }
  runCompare(other.name, other.tag);
});

/* ---------- Match details ---------- */

let detailMatch = null;
let detailPick = 0;
let detailRound = 0;
const kdOf = (p) => (p.deaths ? p.kills / p.deaths : p.kills);
const isMine = (p) => !!account && lower(p.name) === lower(account.name) && lower(p.tag) === lower(account.tag);

function openMatch(id) {
  const m = matches.find((x) => String(x.id) === String(id));
  if (!m) return;
  detailMatch = m;
  detailPick = m.details ? Math.max(0, m.details.players.findIndex(isMine)) : 0;
  detailRound = 0;
  renderMatchDetail();
  const dialog = $("match-detail");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

function highlightsEl(d) {
  const box = el("div", "md-chips");
  const best = (key) => d.players.reduce((a, b) => (b[key] > a[key] ? b : a));
  const top = best("acs");
  box.append(el("span", "md-chip", `Top score: ${top.name} (ACS ${top.acs})`));
  const dmg = best("adr");
  box.append(el("span", "md-chip", `Most damage per round: ${dmg.name} (${dmg.adr})`));
  const fb = best("fb");
  if (fb.fb >= 2) box.append(el("span", "md-chip", `Most first bloods: ${fb.name} (${fb.fb})`));
  return box;
}

function playerRow(p, i) {
  const row = el("button", "pl-row");
  row.type = "button";
  row.setAttribute("aria-pressed", String(i === detailPick));
  const who = el("span", "pl-name");
  if (p.tier && parseRank(p.tier)) who.append(rankBadge(p.tier, 22));
  const text = el("span", "pl-text");
  text.append(el("strong", "", `${p.name}#${p.tag}${isMine(p) ? " · you" : ""}`), el("small", "", p.agent + (p.tier ? ` · ${p.tier}` : "")));
  who.append(text);
  const kd = kdOf(p);
  const cells = [
    ["K / D / A", `${p.kills} / ${p.deaths} / ${p.assists}`],
    ["K/D", kd.toFixed(2), kd >= 1 ? "r-win" : "r-loss"],
    ["ACS", p.acs], ["ADR", p.adr], ["HS%", p.hs + "%"], ["FB / FD", `${p.fb} / ${p.fd}`],
  ];
  row.append(who, ...cells.map(([label, value, cls]) => {
    const cell = el("span", cls || "", String(value));
    cell.dataset.label = label;
    return cell;
  }));
  row.addEventListener("click", () => { detailPick = i; renderMatchDetail(); });
  return row;
}

const STAR_SVG = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.9-4.2 4.1 1 5.8L12 16.9l-5.2 2.8 1-5.8-4.2-4.1 5.8-.9z"/></svg>';

// Shown right under the selected player: open their profile, or save them as a favorite.
function playerActions(p) {
  const bar = el("div", "pl-actions");
  const acc = { name: p.name, tag: p.tag, region: null };
  if (!isMine(p)) {
    const view = el("button", "quiet small", "View profile");
    view.type = "button";
    view.addEventListener("click", () => viewProfile(p));
    bar.append(view);
  }
  const on = isFavorite(acc);
  const fav = el("button", "quiet small fav");
  fav.type = "button";
  fav.setAttribute("aria-pressed", String(on));
  fav.innerHTML = `${STAR_SVG}<span>${on ? "Favorited" : "Favorite"}</span>`;
  fav.addEventListener("click", () => { toggleFavorite(acc); renderMatchDetail(); });
  bar.append(fav);
  return bar;
}

function teamEl(d, id, label) {
  const box = el("section", "team");
  const head = el("div", "team-head");
  head.append(el("span", "", label));
  const t = d.teams[id];
  if (t) {
    const outcome = t.won > t.lost ? "Won" : t.won < t.lost ? "Lost" : "Draw";
    head.append(el("span", "res " + (t.won > t.lost ? "r-win" : t.won < t.lost ? "r-loss" : "r-draw"), `${outcome} ${t.won} – ${t.lost}`));
  }
  const labels = el("div", "pl-head");
  ["Player", "K / D / A", "K/D", "ACS", "ADR", "HS%", "FB / FD"].forEach((l) => labels.append(el("span", "", l)));
  box.append(head, labels);
  d.players
    .map((p, i) => [p, i])
    .filter(([p]) => p.team === id)
    .sort((a, b) => b[0].acs - a[0].acs)
    .forEach(([p, i]) => {
      box.append(playerRow(p, i));
      if (i === detailPick) box.append(playerActions(p));
    });
  return box;
}

function duelsEl(d) {
  const sel = d.players[detailPick];
  const box = el("section", "duels");
  box.append(el("h3", "", `Duels: ${sel.name}`), el("p", "hint", "Kills against each opponent, and how often they killed back. Select a player above to see their duels, open their profile or save them as a favorite."));
  if (!d.duels.length) {
    box.append(el("p", "empty", "The API didn't return kill details for this match."));
    return box;
  }
  const count = (a, b) => (d.duels.find(([x, y]) => x === a && y === b) || [0, 0, 0])[2];
  d.players
    .map((p, i) => ({ p, k: count(detailPick, i), back: count(i, detailPick) }))
    .filter(({ p }) => p.team !== sel.team)
    .sort((a, b) => (b.k - b.back) - (a.k - a.back) || b.k - a.k)
    .forEach(({ p, k, back }) => {
      const net = k - back;
      const name = el("span", "");
      name.append(document.createTextNode(p.name), el("small", "", p.agent));
      const bar = el("div", "bar" + (k + back ? "" : " idle"));
      const fill = el("div", "fill");
      fill.style.width = k + back ? (k / (k + back)) * 100 + "%" : "0%";
      bar.append(fill);
      const score = el("span", "duel-score");
      score.append(document.createTextNode(`${k} – ${back} `), el("span", net > 0 ? "r-win" : net < 0 ? "r-loss" : "r-draw", net > 0 ? `+${net}` : String(net)));
      const row = el("div", "duel-row");
      row.append(name, bar, score);
      box.append(row);
    });
  return box;
}

const sameMatch = (a, b) => String(a.id) === String(b.id);

// Neighbours follow the match log order (current game mode, newest first).
function detailList() {
  const list = focusOn ? focusMatches() : filterMatchLog(scope()); // from an agent or map page, step through its matches
  return list.some((x) => sameMatch(x, detailMatch)) ? list : byDate();
}

function stepMatch(step) {
  const list = detailList();
  const next = list[list.findIndex((x) => sameMatch(x, detailMatch)) + step];
  if (next) openMatch(next.id);
}

function renderMatchDetail() {
  const m = detailMatch;
  const dialog = $("match-detail");
  const scroll = dialog.scrollTop;
  const list = detailList();
  const at = list.findIndex((x) => sameMatch(x, m));
  $("md-prev").disabled = at <= 0;
  $("md-next").disabled = at < 0 || at >= list.length - 1;
  const stripScroll = dialog.querySelector(".tl-strip")?.scrollLeft || 0;
  $("md-title").textContent = `${m.map} · ${m.mode}`;
  $("md-sub").textContent = `${dayName(m.date)}${m.startedAt ? " " + clockTime(m) : ""} · ${m.result[0].toUpperCase() + m.result.slice(1)} ${m.roundsWon} – ${m.roundsLost}`;
  const change = matchRr(m);
  if (/compet/i.test(m.mode)) {
    $("md-sub").append(document.createTextNode(" · "), el("span", rrClass(change), rrLabel(change)));
    const rank = matchRank(m);
    if (rank) {
      $("md-sub").append(document.createTextNode(` · ${rank.tier}${rank.rr === null ? "" : `, ${rank.rr} RR after`}`));
      if (rank.move) $("md-sub").append(document.createTextNode(" "), rankMoveEl(rank.move));
    }
  }
  const body = $("md-body");
  const d = m.details;
  if (!d) {
    body.replaceChildren(reviewMatchEl(m), loadMatchEl(m, "Player details and rounds aren't saved for this match yet.", "Load match details"));
    return;
  }
  const mine = d.players.find(isMine);
  const myTeam = d.myTeam || (mine && mine.team) || d.players[0].team;
  const otherTeams = [...new Set(d.players.map((p) => p.team))].filter((t) => t !== myTeam);
  const timeline = timelineEl(m, myTeam);
  body.replaceChildren(
    highlightsEl(d),
    teamEl(d, myTeam, "Your team"),
    ...otherTeams.map((t) => teamEl(d, t, "Opponents")),
    timeline,
    duelsEl(d),
    killMapEl(m, timeline),
    reviewMatchEl(m)
  );
  const strip = body.querySelector(".tl-strip");
  if (strip) strip.scrollLeft = stripScroll;
  dialog.scrollTop = scroll;
}

/* ---------- Round timeline ---------- */

const BUY_NAMES = { pistol: "Pistol", eco: "Eco", force: "Force buy", full: "Full buy" };
const BUY_MARKS = { pistol: "P", eco: "$", force: "$$", full: "$$$" };
const END_NAMES = { elim: "Elimination", bomb: "Spike detonated", defuse: "Spike defused", time: "Time ran out", ff: "Surrender" };
const END_ICONS = {
  elim: '<path d="M7 7l10 10M17 7L7 17"/>',
  bomb: '<path d="M12 3l4.5 9L12 21l-4.5-9z"/>',
  defuse: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  time: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>',
  ff: '<path d="M6 21V4h11l-2 4 2 4H6"/>',
};
const endIcon = (e) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${END_ICONS[e] || ""}</svg>`;
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// One request for a single match, to fill in player details or rounds that were not saved before.
async function loadFullMatch(id) {
  const owner = account;
  const region = await resolveProfileRegion(owner);
  if (account !== owner) return;
  const json = await api(`/valorant/v4/match/${encodeURIComponent(region)}/${encodeURIComponent(id)}`);
  if (account !== owner) return;
  const parsed = parseMatch(json?.data);
  if (!parsed) throw new Error("HenrikDev couldn't return this match. Try again later.");
  if (!parsed.timeline) parsed.timeline = []; // remembered as empty, so it isn't requested again
  matches = sortMatches(matches.map((x) => (String(x.id) === String(id) ? parsed : x)));
  saveMatches();
  render();
  if (detailMatch && String(detailMatch.id) === String(id)) {
    detailMatch = parsed;
    renderMatchDetail();
  }
}

function loadMatchEl(m, text, label) {
  const box = el("div", "tl-load");
  const note = el("p", "hint", `${text} Loading it uses one request to HenrikDev.`);
  const button = el("button", "quiet small", label);
  button.type = "button";
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Loading…";
    try {
      await loadFullMatch(m.id);
    } catch (e) {
      note.className = "error";
      note.textContent = e.message || "Could not load this match.";
      button.disabled = false;
      button.textContent = "Try again";
    }
  });
  box.append(note, button);
  return box;
}

function timelineEl(m, myTeam) {
  const box = el("section", "timeline");
  box.append(el("h3", "", "Rounds"));
  const rounds = m.timeline;
  if (!rounds) {
    box.append(loadMatchEl(m, "The round timeline isn't saved for this match yet.", "Load rounds"));
    return box;
  }
  if (!rounds.length) {
    box.append(el("p", "empty", "The API didn't return round data for this match."));
    return box;
  }
  box.append(el("p", "hint", "Who won each round, how it ended and how your team bought. A dot marks a spike plant. Select a round to see the kills."));
  const strip = el("div", "tl-strip");
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", "Rounds");
  const detail = el("div", "tl-detail");
  detail.setAttribute("aria-live", "polite");
  const buttons = rounds.map((r, i) => {
    const kind = r.b && Number.isFinite(r.b[0]) ? buyKind(i, r.b[0]) : null;
    const b = el("button", `tl-round ${r.w ? "won" : "lost"}${r.p ? " planted" : ""}${i === 12 || i === 24 ? " tl-half" : ""}`);
    b.type = "button";
    b.innerHTML = `<b>${i + 1}</b>${endIcon(r.e)}<small>${kind ? BUY_MARKS[kind] : ""}</small>`;
    b.setAttribute("aria-label", [`Round ${i + 1}: ${r.w ? "won" : "lost"}`, END_NAMES[r.e], kind && BUY_NAMES[kind], r.p && "spike planted"].filter(Boolean).join(", "));
    b.addEventListener("click", () => select(i));
    return b;
  });
  const select = (i) => {
    detailRound = i;
    buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(j === i)));
    detail.replaceChildren(...roundDetailEls(m, i, myTeam));
  };
  strip.append(...buttons);
  const legend = el("div", "tl-legend");
  legend.innerHTML = Object.keys(END_NAMES).map((e) => `<span>${endIcon(e)}${END_NAMES[e]}</span>`).join("") +
    `<span>P pistol · $ eco · $$ force · $$$ full buy</span><span><i class="tl-dot"></i>Spike planted</span>`;
  box.append(strip, legend, detail);
  select(Math.min(detailRound, rounds.length - 1));
  return box;
}

function roundDetailEls(m, i, myTeam) {
  const r = m.timeline[i];
  const players = m.details.players;
  const ally = (idx) => !!players[idx] && players[idx].team === myTeam;
  const who = (idx) => {
    const p = players[idx];
    const span = el("span", "tl-who");
    if (!p) { span.textContent = "Unknown"; return span; }
    span.append(el("b", ally(idx) ? "r-win" : "r-loss", p.name + (isMine(p) ? " (you)" : "")), el("small", "", p.agent));
    return span;
  };

  const head = el("div", "tl-head");
  const side = r.s === "A" ? "Attack" : r.s === "D" ? "Defence" : "";
  head.append(el("strong", r.w ? "r-win" : "r-loss", `Round ${i + 1} · ${r.w ? "Won" : "Lost"}`), el("span", "muted", [END_NAMES[r.e], side].filter(Boolean).join(" · ")));

  const chips = el("div", "md-chips tl-buys");
  if (r.b) [["Your team", r.b[0]], ["Opponents", r.b[1]]].forEach(([label, v]) => {
    if (Number.isFinite(v)) chips.append(el("span", "md-chip", `${label}: ${BUY_NAMES[buyKind(i, v)]} · ${v.toLocaleString()} average loadout`));
  });
  const kills = r.k || [];
  const ours = kills.filter(([k, v]) => ally(k) && !ally(v)).length;
  const theirs = kills.filter(([k, v]) => k >= 0 && !ally(k) && ally(v)).length;
  if (kills.length) chips.append(el("span", "md-chip", `Kills ${ours} – ${theirs}`));

  const events = kills.map(([k, v, t]) => ({ t, k, v }));
  if (r.p) events.push({ t: r.p[1], spike: r.p[0], text: ` planted the spike${r.p[2] ? " on " + r.p[2] : ""}` });
  if (r.d) events.push({ t: r.d[1], spike: r.d[0], text: " defused the spike" });
  events.sort((a, b) => a.t - b.t);
  const feed = el("ol", "tl-feed");
  events.forEach((e) => {
    const li = el("li", e.text ? "spike" : "");
    li.append(el("span", "tl-time", clock(e.t)));
    const line = el("span", "tl-line");
    if (e.text) line.append(who(e.spike), document.createTextNode(e.text));
    else if (e.k < 0 || e.k === e.v) line.append(who(e.v), document.createTextNode(" died"));
    else line.append(who(e.k), document.createTextNode(" killed "), who(e.v));
    li.append(line);
    feed.append(li);
  });
  return [head, chips, events.length ? feed : el("p", "empty", "No kills recorded for this round.")];
}

function bindHelp() {
  const dialog = $("help");
  document.querySelectorAll("[data-open-help]").forEach((b) => b.addEventListener("click", () => {
    closeAccountMenu();
    dialog.showModal();
    dialog.scrollTop = 0;
  }));
  $("help-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
}

function setPrevious(acc) {
  previousAccount = acc;
  if (acc) store.set(KEY_PREVIOUS, JSON.stringify(acc)); else store.remove(KEY_PREVIOUS);
}

function viewProfile(p) {
  if (!previousAccount && account && !sameId(account, p)) setPrevious({ ...account });
  $("match-detail").close();
  $("focus").close();
  showTab("overview");
  openAccount({ name: p.name, tag: p.tag, region: null });
}

function renderBackLink() {
  const link = $("back-link");
  const away = !!previousAccount && !!account && !sameId(previousAccount, account);
  link.hidden = !away;
  if (away) link.textContent = `← Back to ${previousAccount.name}#${previousAccount.tag}`;
  else if (previousAccount) setPrevious(null); // you are back home
}

function bindMatchDetail() {
  $("log").addEventListener("click", (e) => {
    const target = e.target.closest("[data-match]");
    if (target) openMatch(target.dataset.match);
  });
  const dialog = $("match-detail");
  $("md-close").addEventListener("click", () => dialog.close());
  $("md-prev").addEventListener("click", () => stepMatch(-1));
  $("md-next").addEventListener("click", () => stepMatch(1));
  dialog.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest("input, select, textarea")) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); stepMatch(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepMatch(1); }
  });
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // click on the dimmed backdrop
}

/* ---------- Match log length ---------- */

const LOG_PAGE = 10;
let logPage = 0;
function turnLogPage(step) {
  logPage += step;
  renderLog(scope());
  $("tab-matches").scrollIntoView({ block: "start" });
}
document.querySelectorAll("[data-pager] [data-step]").forEach((button) => {
  button.addEventListener("click", () => turnLogPage(Number(button.dataset.step)));
});

/* ---------- "Saved on this device" notice ---------- */

function setupStorageNotice() {
  const dialog = $("storage-notice");
  if (!dialog || typeof dialog.show !== "function") return;
  $("storage-link").addEventListener("click", () => dialog.show()); // a small card that leaves the page usable
  if (store.get("vt:notice-seen") === "2") return; // "2" = seen since the consent rule was added
  dialog.show();
  dialog.addEventListener("close", () => store.set("vt:notice-seen", "2"), { once: true });
}

setupStorageNotice();
initEnhancements();
init();
