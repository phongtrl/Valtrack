/* Time filter shared by Overview and Performance. Loaded before script.js. */
const KEY_PERIOD = "vt:period";
const PERIODS = { all: "All time", week: "7 days", month: "30 days", act: "This act" };
let currentAct = null; // { start, end } in ms

const periodChoice = () => {
  const saved = store.get(KEY_PERIOD);
  return !PERIODS[saved] || (saved === "act" && !currentAct) ? "all" : saved;
};

// Whole days: "7 days" is today and the six days before it.
function periodStart(choice = periodChoice()) {
  if (choice === "act") return currentAct.start;
  if (choice === "all") return 0;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (choice === "week" ? 6 : 29));
  return d.getTime();
}

function inPeriod(list) {
  const start = periodStart();
  return start ? list.filter((m) => matchTime(m) >= start) : list;
}

// "in the last 7 days", for messages.
const periodPhrase = () => ({ all: "", week: " in the last 7 days", month: " in the last 30 days", act: " in this act" })[periodChoice()];

function renderPeriod() {
  const select = $("period-filter");
  select.querySelector('[value="act"]').disabled = !currentAct;
  select.value = periodChoice();
}

// One clear line instead of a page of empty cards when nothing was played in the chosen period.
function renderPeriodEmpty(empty) {
  $("period-empty").hidden = !empty;
  $("period-empty-text").textContent = `No matches${periodPhrase()}.`;
  $("app").classList.toggle("no-matches-in-period", empty);
}

// Act dates come from valorant-api.com, the same site that supplies the map images.
async function loadAct() {
  try {
    const acts = await cached("acts", 7 * DAY, async () => {
      const res = await fetch("https://valorant-api.com/v1/seasons");
      if (!res.ok) throw new Error("Act dates unavailable");
      const rows = (await res.json())?.data;
      const list = (Array.isArray(rows) ? rows : [])
        .filter((s) => /::Act$/.test(s?.type || ""))
        .map((s) => ({ start: Date.parse(s.startTime), end: Date.parse(s.endTime) }))
        .filter((s) => s.start < s.end);
      if (!list.length) throw new Error("Act dates unavailable");
      return list;
    });
    const now = Date.now();
    currentAct = acts.find((a) => a.start <= now && now < a.end) || null;
  } catch (e) {
    currentAct = null; // the choice stays greyed out until the dates can be loaded
  }
  renderPeriod();
  if (currentAct && store.get(KEY_PERIOD) === "act" && account && matchesReady) render();
}

function bindPeriod() {
  const select = $("period-filter");
  Object.entries(PERIODS).forEach(([value, label]) => select.append(new Option(label, value)));
  select.addEventListener("change", () => { store.set(KEY_PERIOD, select.value); render(); });
  $("period-reset").addEventListener("click", () => { store.set(KEY_PERIOD, "all"); render(); });
  renderPeriod();
  void loadAct();
}
