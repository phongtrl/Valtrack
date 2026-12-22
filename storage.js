/* Match history in the browser's database (IndexedDB), which has far more room than localStorage.
   Settings and rank history stay in localStorage. Loaded before script.js. */
const DB_NAME = "valtrack";
let dbOpening = null;
const storedMatches = new WeakSet(); // match objects already written, so only new or changed ones are saved

// Resolves to null when the browser offers no database; matches then stay in localStorage as before.
function openDb() {
  dbOpening = dbOpening || new Promise((resolve) => {
    if (!window.indexedDB) { resolve(null); return; }
    const giveUp = setTimeout(() => resolve(null), 4000);
    const done = (db) => { clearTimeout(giveUp); resolve(db); };
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("matches", { keyPath: ["owner", "id"] });
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbOpening = null; };
        db.onclose = () => { dbOpening = null; };
        done(db);
      };
      req.onerror = () => done(null);
    } catch (e) { done(null); }
  });
  return dbOpening;
}

// Runs work(objectStore) and resolves once everything is safely written. Phones can drop the connection
// while the app is in the background, so a failed try reconnects once.
async function withMatchStore(mode, work) {
  for (let attempt = 0; ; attempt++) {
    const db = await openDb();
    if (!db) throw new Error("No database");
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("matches", mode);
        const req = work(tx.objectStore("matches"));
        tx.oncomplete = () => resolve(req?.result);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error("Database error"));
      });
    } catch (e) {
      if (attempt || e?.name === "QuotaExceededError") throw e;
      dbOpening = null;
    }
  }
}

async function putMatches(owner, list) {
  if (!list.length) return;
  await withMatchStore("readwrite", (s) => { list.forEach((m) => s.put({ owner, id: String(m.id), match: m })); });
  list.forEach((m) => storedMatches.add(m));
}

function localMatches(owner) {
  try {
    const parsed = JSON.parse(store.get(owner) || "[]");
    return Array.isArray(parsed) ? parsed.map(normalizeMatch) : [];
  } catch (e) {
    return [];
  }
}

// Matches saved by versions before 5.2 are moved over. The old copy is only removed after the new one is written.
async function loadMatches(owner = matchKey()) {
  const old = localMatches(owner);
  try {
    const rows = await withMatchStore("readonly", (s) => s.getAll(IDBKeyRange.bound([owner], [owner, []])));
    const all = new Map(rows.map((r) => [r.id, r.match]));
    all.forEach((m) => storedMatches.add(m));
    const moved = old.filter((m) => m && m.id && !(all.get(String(m.id))?.details && !m.details));
    moved.forEach((m) => all.set(String(m.id), m));
    if (old.length) {
      await putMatches(owner, moved);
      store.remove(owner);
      askToKeepStorage();
    }
    return sortMatches([...all.values()]);
  } catch (e) {
    return sortMatches(old);
  }
}

async function saveMatches() {
  const owner = matchKey(), list = matches; // fixed now: another profile may be opened while this is written
  if (!(await openDb())) { saveMatchesLocally(owner, list); return; }
  try {
    await putMatches(owner, list.filter((m) => !storedMatches.has(m)));
  } catch (e) {
    if (matchKey() === owner) setStatus("Couldn't save in this browser. Use Export to keep your data.", true);
  }
}

// Asks the browser not to clear the history when the device runs low on space. Firefox would show a question, so it is left out.
function askToKeepStorage() {
  if (!/firefox/i.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {});
}
