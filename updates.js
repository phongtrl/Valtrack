/* App updates and release notes. Loaded before script.js; it only uses script.js globals when its functions are called.
   The published changelog.js says which version is newest, so a check is one small request and never touches the match data source. */

const KEY_SEEN_VERSION = "vt:seen-version";
const UPDATE_EVERY = 30 * 60e3; // automatic checks while Valtrack is open
let newReleases = []; // published releases newer than the one running, newest first
let updateCheckedAt = 0;
let updateDismissed = "";

function isNewerVersion(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

async function fetchReleases() {
  const res = await fetch(`changelog.js?check=${Date.now()}`, { cache: "no-store" }); // sw.js never caches ?check=
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = new Function(`${await res.text()}\nreturn RELEASES;`)(); // our own file, the same one the page loads as a script
  if (!Array.isArray(list) || !list[0]?.version) throw new Error("Unexpected release list.");
  return list;
}

async function checkForUpdate(manual = false) {
  if (!manual && Date.now() - updateCheckedAt < UPDATE_EVERY) return;
  updateCheckedAt = Date.now();
  if (manual) {
    updateDismissed = ""; // asking again also brings back an update you put off
    $("update-status").textContent = "Checking…";
    setUpdateIcons("checking");
    $("update-menu-note").textContent = "";
  }
  try {
    const [list] = await Promise.all([fetchReleases(), manual && new Promise((r) => setTimeout(r, 900))]); // long enough to see the symbol move
    newReleases = list.filter((r) => isNewerVersion(r.version, RELEASES[0].version));
    renderUpdate();
    if (manual) reportCheck(newReleases.length ? "" : "done", newReleases.length ? "" : "Up to date");
  } catch (e) {
    if (!manual) return;
    const message = "Couldn't check for updates. Check your connection and try again.";
    $("update-status").textContent = message;
    reportCheck("", "Couldn't check");
  }
}

// state: "checking" moves the arrow, "done" shows a tick for a moment, "" is the normal symbol.
function setUpdateIcons(state) {
  document.querySelectorAll(".update-icon").forEach((b) => {
    b.classList.toggle("checking", state === "checking");
    b.classList.toggle("done", state === "done");
    b.disabled = state === "checking";
    b.setAttribute("aria-busy", String(state === "checking"));
  });
}

function reportCheck(state, message) {
  setUpdateIcons(state);
  $("update-menu-note").textContent = message;
  setTimeout(() => {
    if ($("update-menu").classList.contains("checking")) return; // a new check has started
    setUpdateIcons("");
    $("update-menu-note").textContent = "";
  }, 3000);
}

function releaseEl(r, tag) {
  const entry = el("article", "release" + (tag ? " current" : ""));
  const title = el("h3");
  title.append(el("span", "ver", "v" + r.version), document.createTextNode(r.title));
  if (tag) title.append(el("small", "muted", tag));
  const list = el("ul");
  r.items.forEach((text) => list.append(el("li", "", text)));
  entry.append(title, list);
  return entry;
}

function renderUpdate() {
  const next = newReleases[0];
  $("update-status").textContent = next
    ? `Version ${next.version} is ready. You have ${RELEASES[0].version}.`
    : `You have the newest version, ${RELEASES[0].version}.`;
  $("update-now").hidden = !next;
  $("update-check").hidden = !!next;
  $("update-menu").classList.toggle("available", !!next);
  $("changelog-body").replaceChildren(
    ...newReleases.map((r) => releaseEl(r, "New")),
    ...RELEASES.map((r, i) => releaseEl(r, i === 0 ? "Installed" : ""))
  );
  document.querySelectorAll("[data-open-changelog]").forEach((b) => {
    b.textContent = next ? `Update to v${next.version}` : `Version history (v${RELEASES[0].version})`;
  });
  if (next && next.version !== updateDismissed && !$("changelog").open) showUpdateToast(`Valtrack ${next.version} is ready: ${next.title}`, true);
}

function showUpdateToast(text, canUpdate) {
  $("update-toast-text").textContent = text;
  $("update-toast-now").hidden = !canUpdate;
  $("update-toast-close").textContent = canUpdate ? "Later" : "Dismiss";
  $("update-toast").hidden = false;
}

function openChangelog() {
  closeAccountMenu();
  setNav(false);
  $("update-toast").hidden = true;
  const dialog = $("changelog");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

// Resolves when a newly found service worker has stored the new files, or right away when there is none.
async function installNewWorker() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return false;
  await reg.update();
  const worker = reg.installing || reg.waiting;
  if (!worker) return false;
  return new Promise((resolve) => {
    const settle = () => {
      if (worker.state === "activated") resolve(true);
      else if (worker.state === "redundant") resolve(false);
    };
    worker.addEventListener("statechange", settle);
    settle();
    setTimeout(() => resolve(false), 20000);
  });
}

async function applyUpdate() {
  const buttons = [$("update-now"), $("update-toast-now")];
  buttons.forEach((b) => { b.disabled = true; b.textContent = "Updating…"; });
  try {
    const installed = await installNewWorker();
    // No new worker: drop our stored copies so the reload fetches the published files. Matches live elsewhere and are untouched.
    if (!installed && window.caches) {
      const files = new Set();
      for (const key of await caches.keys()) {
        if (!key.startsWith("vt-")) continue;
        (await (await caches.open(key)).keys()).forEach((r) => files.add(r.url));
        await caches.delete(key);
      }
      await Promise.all([...files].map((url) => fetch(url, { cache: "reload" }))); // also past the browser's own cache
    }
    location.reload();
  } catch (e) {
    buttons.forEach((b) => { b.disabled = false; b.textContent = "Update now"; });
    $("update-status").textContent = "The update didn't finish. Check your connection and try again.";
    openChangelog();
  }
}

function bindUpdates() {
  const dialog = $("changelog");
  renderUpdate();
  document.querySelectorAll("[data-open-changelog]").forEach((b) => b.addEventListener("click", openChangelog));
  $("changelog-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  $("update-menu").addEventListener("click", () => { $("update-toast").hidden = true; checkForUpdate(true); });
  $("update-check").addEventListener("click", () => checkForUpdate(true));
  $("update-now").addEventListener("click", applyUpdate);
  $("update-toast-now").addEventListener("click", applyUpdate);
  $("update-toast-notes").addEventListener("click", openChangelog);
  $("update-toast-close").addEventListener("click", () => {
    updateDismissed = newReleases[0]?.version || "";
    $("update-toast").hidden = true;
  });

  // After an update, say so once. New visitors have nothing to compare with, so they see nothing.
  const current = RELEASES[0].version;
  const seen = store.get(KEY_SEEN_VERSION);
  if (seen ? isNewerVersion(current, seen) : store.get(KEY_ACCOUNT)) showUpdateToast(`Valtrack was updated to ${current}: ${RELEASES[0].title}`, false);
  store.set(KEY_SEEN_VERSION, current);

  if (!location.protocol.startsWith("http")) return; // opened as a file: nothing to check against
  setTimeout(checkForUpdate, 4000);
  setInterval(checkForUpdate, UPDATE_EVERY);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkForUpdate(); });
}
