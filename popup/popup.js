(async function () {
  "use strict";

  const Store = self.DejaStore;
  const $ = (id) => document.getElementById(id);

  const viewConsent = $("view-consent");
  const viewMain = $("view-main");
  const statusLine = $("status-line");
  const hintLine = $("hint-line");

  function show(el) {
    viewConsent.classList.add("hidden");
    viewMain.classList.add("hidden");
    el.classList.remove("hidden");
  }

  function setStatus(msg) {
    statusLine.textContent = msg || "";
    if (msg) {
      setTimeout(() => {
        if (statusLine.textContent === msg) statusLine.textContent = "";
      }, 2400);
    }
  }

  function timeAgo(ts) {
    if (!ts) return "never";
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 10) return "just now";
    if (s < 60) return s + "s ago";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    return Math.floor(s / 3600) + "h ago";
  }

  function setDensityUI(density) {
    document.querySelectorAll(".seg__btn").forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.d === density);
    });
  }

  async function refreshStats() {
    const s = await Store.stats();
    const session = await Store.getSession();
    const bag = await chrome.storage.local.get([
      "deja_runtime_stats_v1",
      "deja_debug_v1",
    ]);
    const r = bag.deja_runtime_stats_v1 || { badges: 0, byKind: {} };
    const d = bag.deja_debug_v1;

    $("stat-memory").textContent = String(s.total);
    $("stat-session").textContent = String(session.saved || 0);
    $("stat-badges").textContent = String(r.badges || session.marked || 0);

    $("k-seen").textContent = String(
      (session.byKind && session.byKind.seen) || (r.byKind && r.byKind.seen) || 0
    );
    $("k-loop").textContent = String(
      (session.byKind && session.byKind.loop) || (r.byKind && r.byKind.loop) || 0
    );
    $("k-template").textContent = String(
      (session.byKind && session.byKind.template) ||
        (r.byKind && r.byKind.template) ||
        0
    );

    if (s.total > 0) {
      hintLine.textContent =
        "watching · " +
        (d && d.site ? d.site : "feeds") +
        (d && d.at ? " · " + timeAgo(d.at) : "");
    } else if (!d || !d.at) {
      hintLine.textContent = "open linkedin.com/feed or x.com — then hard-refresh";
    } else if (d.found === 0) {
      hintLine.textContent = "on page but 0 posts · scroll the feed";
    } else {
      hintLine.textContent =
        "scanned " + d.found + " · memory will grow as you scroll";
    }
  }

  async function bindSettings(settings) {
    $("toggle-enabled").checked = !!settings.enabled;
    $("site-linkedin").checked = !!settings.sites.linkedin;
    $("site-x").checked = !!settings.sites.x;
    $("show-seen").checked = !!settings.showSeen;
    $("show-loop").checked = !!settings.showLoop;
    $("show-template").checked = !!settings.showTemplate;
    $("dim-posts").checked = settings.dimPosts !== false;
    setDensityUI(settings.density || "balanced");
  }

  async function boot() {
    const settings = await Store.getSettings();
    if (!settings.consentAccepted) {
      show(viewConsent);
    } else {
      show(viewMain);
      await bindSettings(settings);
      await refreshStats();
    }
  }

  $("btn-consent").addEventListener("click", async () => {
    await Store.setSettings({ consentAccepted: true, enabled: true });
    show(viewMain);
    await bindSettings(await Store.getSettings());
    await refreshStats();
    setStatus("hard-refresh your feed (⌘⇧R)");
  });

  $("toggle-enabled").addEventListener("change", async (e) => {
    await Store.setSettings({ enabled: e.target.checked });
    setStatus(e.target.checked ? "watching" : "paused");
  });

  async function siteToggle(key, checked) {
    const cur = await Store.getSettings();
    await Store.setSettings({ sites: { ...cur.sites, [key]: checked } });
  }

  $("site-linkedin").addEventListener("change", (e) =>
    siteToggle("linkedin", e.target.checked)
  );
  $("site-x").addEventListener("change", (e) => siteToggle("x", e.target.checked));

  $("show-seen").addEventListener("change", async (e) => {
    await Store.setSettings({ showSeen: e.target.checked });
  });
  $("show-loop").addEventListener("change", async (e) => {
    await Store.setSettings({ showLoop: e.target.checked });
  });
  $("show-template").addEventListener("change", async (e) => {
    await Store.setSettings({ showTemplate: e.target.checked });
  });
  $("dim-posts").addEventListener("change", async (e) => {
    await Store.setSettings({ dimPosts: e.target.checked });
    setStatus(e.target.checked ? "dim on" : "dim off");
  });

  document.getElementById("density-seg").addEventListener("click", async (e) => {
    const btn = e.target.closest(".seg__btn");
    if (!btn) return;
    const density = btn.dataset.d;
    await Store.setSettings({ density });
    setDensityUI(density);
    setStatus("density · " + density);
  });

  $("btn-clear").addEventListener("click", async () => {
    if (!confirm("Clear local memory?")) return;
    await Store.clearMemory();
    await chrome.storage.local.set({
      deja_runtime_stats_v1: {
        badges: 0,
        byKind: { seen: 0, loop: 0, template: 0 },
        bySite: { linkedin: 0, x: 0 },
      },
      deja_session_v1: {
        started: Date.now(),
        saved: 0,
        marked: 0,
        byKind: { seen: 0, loop: 0, template: 0 },
      },
      deja_embed_cache_v1: {},
    });
    await refreshStats();
    setStatus("cleared");
  });

  $("btn-options").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") refreshStats();
  });

  boot();
})();
