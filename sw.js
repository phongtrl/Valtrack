/* Offline support: the app files are cached and refreshed in the background. API calls are never cached. */
const CACHE = "vt-v551-sharp-logo";
const SHELL = ["./", "index.html", "style.css", "script.js", "insights.js", "friends.js", "store.js", "enhancements.js", "review.js", "focus.js", "coach.js", "storage.js", "period.js", "back.js", "changelog.js", "updates.js", "manifest.webmanifest", "icon-sharp.svg", "icon-sharp-192.png", "icon-sharp-512.png", "icon-sharp-180.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("vt-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // HenrikDev requests go straight to the network
  if (url.searchParams.has("check")) return; // version checks must see the published file
  e.respondWith(
    caches.match(req).then((hit) => {
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => hit || caches.match("index.html"));
      return hit || fresh; // serve the cached copy at once, refresh it behind the scenes
    })
  );
});
