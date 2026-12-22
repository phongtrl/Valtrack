/* The phone's back button or gesture steps back inside the app: it closes what is open, then returns to Overview,
   then to your own profile. Only after that does it leave Valtrack. Loaded after script.js.
   Every open layer has one browser history entry, and the two are kept in step. */
(() => {
  const dialogs = ["focus", "match-detail", "help", "changelog"].map($);
  const menu = $("account-menu"), link = $("back-link");
  const opened = []; // dialogs in the order they were opened
  let depth = Number(history.state?.vt) || 0;
  let leaving = false; // our own history.go() is on its way

  const layers = () => [
    !link.hidden && (() => { link.click(); link.hidden = true; }),
    activeTab !== "overview" && (() => showTab("overview")),
    !menu.hidden && closeAccountMenu,
    ...opened.map((d) => () => d.close()),
  ].filter(Boolean);

  function sync() {
    if (leaving) return;
    dialogs.forEach((d) => {
      const at = opened.indexOf(d);
      if (d.open && at < 0) opened.push(d);
      if (!d.open && at >= 0) opened.splice(at, 1);
    });
    const want = $("app").hidden ? 0 : layers().length;
    while (depth < want) history.pushState({ vt: ++depth }, "");
    if (depth > want) { leaving = true; history.go(want - depth); }
  }

  window.addEventListener("popstate", (e) => {
    depth = Number(e.state?.vt) || 0;
    if (leaving) leaving = false;
    else {
      const open = layers();
      while (open.length > depth) open.pop()();
    }
    sync();
  });

  // Starts at the first touch: entries added without one are skipped by some browsers.
  const start = () => {
    ["pointerdown", "keydown"].forEach((t) => document.removeEventListener(t, start, true));
    const watch = new MutationObserver(sync);
    dialogs.forEach((d) => watch.observe(d, { attributeFilter: ["open"] }));
    [menu, link, $("app")].forEach((n) => watch.observe(n, { attributeFilter: ["hidden"] }));
    document.querySelectorAll(".tab").forEach((t) => watch.observe(t, { attributeFilter: ["aria-selected"] }));
    sync();
  };
  ["pointerdown", "keydown"].forEach((t) => document.addEventListener(t, start, true));
})();
