/**
 * DEJA feed engine — local classify, quiet marks, optional AI.
 */
(function () {
  "use strict";

  const FP = self.DejaFingerprint;
  const Sim = self.DejaSimilarity;
  const Store = self.DejaStore;

  if (!FP || !Sim || !Store) {
    console.error("[DEJA] libs missing");
    return;
  }

  (function injectFont() {
    if (document.getElementById("deja-font-face")) return;
    try {
      const style = document.createElement("style");
      style.id = "deja-font-face";
      const url = chrome.runtime.getURL("assets/SchibstedGrotesk.ttf");
      style.textContent =
        '@font-face{font-family:"Schibsted Grotesk";src:url("' +
        url +
        '") format("truetype");font-weight:100 900;font-style:normal;font-display:swap;}';
      (document.head || document.documentElement).appendChild(style);
    } catch (_) {}
  })();

  const state = {
    settings: null,
    memory: [],
    sessionTemplates: new Map(),
    processed: new WeakSet(),
    savedKeys: new Set(),
    site: null,
    idleTimer: null,
    scanning: false,
    badgeCount: 0,
    savedCount: 0,
    lastFound: 0,
    lastError: "",
  };

  function uid() {
    return "d" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
  }

  async function loadAll() {
    state.settings = await Store.getSettings();
    state.memory = await Store.getMemory();
    return state.settings;
  }

  async function writeDebug(extra) {
    try {
      await chrome.storage.local.set({
        deja_debug_v1: {
          site: state.site,
          url: location.href.slice(0, 160),
          at: Date.now(),
          found: state.lastFound,
          savedSession: state.savedCount,
          memorySize: state.memory.length,
          badges: state.badgeCount,
          enabled: !!(state.settings && state.settings.enabled),
          consent: !!(state.settings && state.settings.consentAccepted),
          error: state.lastError || "",
          ...(extra || {}),
        },
      });
    } catch (_) {}
  }

  function tipCopy(result) {
    if (result.kind === "seen") {
      return {
        title: "Seen",
        body:
          "Nearly identical to something you already scrolled" +
          (result.detail ? " · " + result.detail : "") +
          ". Stored only on this device.",
      };
    }
    if (result.kind === "loop") {
      const how =
        result.via === "ai"
          ? "Semantic match (your API)."
          : result.via === "jaccard"
            ? "Shared vocabulary overlap."
            : "Near-duplicate fingerprint.";
      return {
        title: "Echo",
        body:
          how +
          " Close to an earlier post" +
          (result.detail ? " · " + result.detail : "") +
          ".",
      };
    }
    if (result.kind === "template") {
      return {
        title: "Pattern",
        body:
          "This structure is recycling in your feed" +
          (result.detail ? " · " + result.detail : "") +
          ". Often engagement templates.",
      };
    }
    return { title: "DEJA", body: "" };
  }

  function makeBadge(result) {
    const root = document.createElement("div");
    root.className = "deja-badge-root";
    root.dataset.dejaKind = result.kind;

    const badge = document.createElement("span");
    badge.className = "deja-badge deja-badge--" + result.kind;

    const dot = document.createElement("span");
    dot.className = "deja-badge__dot";
    dot.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "deja-badge__label";
    label.textContent =
      result.kind === "seen"
        ? "seen"
        : result.kind === "loop"
          ? "echo"
          : result.kind === "template"
            ? "pattern"
            : result.label || "mark";

    badge.appendChild(dot);
    badge.appendChild(label);

    if (
      result.detail &&
      result.detail !== "just now" &&
      result.ageMs > 2 * 60 * 1000
    ) {
      const meta = document.createElement("span");
      meta.className = "deja-badge__meta";
      meta.textContent = result.detail;
      badge.appendChild(meta);
    }

    const tip = document.createElement("div");
    tip.className = "deja-tip";
    const copy = tipCopy(result);
    tip.innerHTML = "<b>" + copy.title + "</b>" + copy.body;

    root.appendChild(badge);
    root.appendChild(tip);
    return root;
  }

  function shouldShow(result, settings) {
    if (!result || result.kind === "none") return false;
    if (result.ageMs == null || result.ageMs < 2 * 60 * 1000) return false;
    if (result.detail === "just now") return false;
    if (result.kind === "seen" && !settings.showSeen) return false;
    if (result.kind === "loop" && !settings.showLoop) return false;
    if (result.kind === "template" && !settings.showTemplate) return false;
    if (result.kind === "template" && (result.hits || 0) < 3) return false;
    return true;
  }

  function placeBadge(node, badge) {
    if (!node) return;
    node.classList.add("deja-card-host");
    const density = (state.settings && state.settings.density) || "balanced";
    const dim = state.settings && state.settings.dimPosts === false ? "0" : "1";
    node.setAttribute("data-deja-density", density);
    node.setAttribute("data-deja-dim", dim);

    const old = node.querySelector(":scope > .deja-badge-root");
    if (old) old.remove();

    try {
      const style = window.getComputedStyle(node);
      if (style.position === "static") node.style.position = "relative";
    } catch (_) {
      node.style.position = "relative";
    }
    node.appendChild(badge);
  }

  function showHud(text) {
    if (!state.settings || !state.settings.showHud) {
      const el = document.getElementById("deja-hud");
      if (el) el.setAttribute("data-hidden", "1");
      return;
    }
    let el = document.getElementById("deja-hud");
    if (!el) {
      el = document.createElement("div");
      el.id = "deja-hud";
      el.setAttribute(
        "style",
        "all:initial;position:fixed;bottom:12px;left:12px;z-index:2147483646;font-family:Schibsted Grotesk,Helvetica Neue,sans-serif;font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:lowercase;color:#f3ece2;background:rgba(44,33,24,.9);border:1px solid #5c4a38;border-radius:999px;padding:5px 10px;pointer-events:none;opacity:.8"
      );
      (document.body || document.documentElement).appendChild(el);
    }
    el.removeAttribute("data-hidden");
    el.textContent = text;
  }

  async function handlePost(raw) {
    const settings = state.settings || (await loadAll());
    if (!settings.enabled || !settings.consentAccepted) return false;
    if (state.site === "linkedin" && !settings.sites.linkedin) return false;
    if (state.site === "x" && !settings.sites.x) return false;

    const { node, text } = raw;
    if (!node || !text || state.processed.has(node)) return false;

    const minLen = settings.minTextLength || 40;
    if (text.length < minLen) return false;

    state.processed.add(node);

    let exactKey, sim, templateSig, tokenSig;
    try {
      exactKey = FP.exactKey(text);
      sim = FP.simhash(text);
      templateSig = FP.templateSig(text);
      tokenSig = FP.tokenSig(text);
    } catch (e) {
      state.lastError = "fp:" + (e && e.message);
      return false;
    }
    if (!sim && !exactKey) return false;

    const post = {
      id: uid(),
      exactKey:
        exactKey ||
        "e:fb:" + FP.hash32(text.slice(0, 100)).toString(16),
      simhash: sim || FP.hash32(text).toString(16).padStart(16, "0"),
      templateSig,
      tokenSig,
      site: state.site,
      seenAt: Date.now(),
      len: text.length,
    };

    if (state.savedKeys.has(post.exactKey)) return true;

    if (templateSig) {
      state.sessionTemplates.set(
        templateSig,
        (state.sessionTemplates.get(templateSig) || 0) + 1
      );
    }

    let result = Sim.classify(post, state.memory, state.sessionTemplates);

    // optional embeddings
    if (
      settings.aiEnabled &&
      settings.apiKey &&
      result.kind === "none"
    ) {
      try {
        const ai = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: "deja:embed", text: text.slice(0, 1200) },
            (r) => resolve(r || { ok: false })
          );
        });
        if (ai.ok && ai.embedding && self.DejaAI) {
          post.embed = ai.embedding;
          let best = null;
          let bestScore = 0;
          for (const m of state.memory) {
            if (!m.embed || !m.embed.length) continue;
            if (Date.now() - (m.seenAt || 0) < 120000) continue;
            const s = self.DejaAI.cosine(ai.embedding, m.embed);
            if (s > bestScore) {
              bestScore = s;
              best = m;
            }
          }
          if (best && bestScore >= 0.88) {
            result = {
              kind: "loop",
              label: "echo",
              detail: Sim.relativeTime(best.seenAt),
              ageMs: Date.now() - (best.seenAt || 0),
              score: bestScore,
              via: "ai",
            };
          }
        }
      } catch (_) {}
    }

    try {
      state.memory = await Store.saveEntry(post);
      state.savedKeys.add(post.exactKey);
      state.savedCount += 1;
      Store.bumpSession("saved").catch(() => {});
    } catch (e) {
      state.lastError = "save:" + (e && e.message);
      return false;
    }

    if (!shouldShow(result, settings)) return true;
    if (node.querySelector && node.querySelector(".deja-badge-root")) return true;

    // dim only if user wants
    if (settings.dimPosts === false) {
      /* still flag for edge mark */
    }

    const badge = makeBadge(result);
    placeBadge(node, badge);
    node.setAttribute("data-deja-flag", result.kind);
    state.badgeCount += 1;
    Store.bumpSession(result.kind).catch(() => {});

    chrome.runtime
      .sendMessage({ type: "deja:badge", site: state.site, kind: result.kind })
      .catch(() => {});

    return true;
  }

  function scheduleScan(extractPosts, delay) {
    clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(() => runScan(extractPosts), delay ?? 500);
  }

  async function runScan(extractPosts) {
    if (state.scanning) return;
    state.scanning = true;
    try {
      const settings = await loadAll();
      state.settings = settings;

      if (!settings.consentAccepted) {
        showHud("deja · open popup");
        await writeDebug({ phase: "no-consent" });
        return;
      }
      if (!settings.enabled) {
        showHud("deja · paused");
        await writeDebug({ phase: "paused" });
        return;
      }

      let posts = [];
      try {
        posts = extractPosts() || [];
      } catch (e) {
        state.lastError = "extract:" + (e && e.message);
        await writeDebug({ phase: "extract-error" });
        return;
      }

      state.lastFound = posts.length;
      const vh = window.innerHeight || 800;

      const ranked = posts
        .map((p) => {
          let top = 0;
          let visible = true;
          try {
            const r = p.node.getBoundingClientRect();
            top = r.top;
            visible = r.bottom > -40 && r.top < vh + 160;
          } catch (_) {}
          return { p, visible, top };
        })
        .sort((a, b) => {
          if (a.visible !== b.visible) return a.visible ? -1 : 1;
          return a.top - b.top;
        })
        .map((x) => x.p)
        .slice(0, 36);

      for (const p of ranked) {
        await handlePost(p);
      }

      showHud(
        "deja · " + state.memory.length + " · " + state.badgeCount + " marked"
      );
      state.lastError = "";
      await writeDebug({ phase: "scan", handled: ranked.length });
    } catch (e) {
      state.lastError = "scan:" + (e && e.message);
      await writeDebug({ phase: "scan-error" });
    } finally {
      state.scanning = false;
    }
  }

  function clearAllMarks() {
    try {
      document.querySelectorAll(".deja-badge-root").forEach((el) => el.remove());
      document.querySelectorAll(".deja-card-host").forEach((el) => {
        el.classList.remove("deja-card-host");
        el.removeAttribute("data-deja-flag");
        el.removeAttribute("data-deja-density");
        el.removeAttribute("data-deja-dim");
      });
    } catch (_) {}
  }

  function start(site, extractPosts, opts) {
    state.site = site;
    const isAllowedPath =
      typeof opts?.isAllowedPath === "function"
        ? opts.isAllowedPath
        : () => true;

    console.info("[DEJA] " + site);

    function tick() {
      if (!isAllowedPath()) {
        clearAllMarks();
        showHud("deja · feed only");
        writeDebug({ phase: "skip-path", path: location.pathname });
        return;
      }
      scheduleScan(extractPosts, 0);
    }

    tick();
    scheduleScan(extractPosts, 700);
    scheduleScan(extractPosts, 2000);

    let scrollT;
    window.addEventListener(
      "scroll",
      () => {
        if (!isAllowedPath()) return;
        clearTimeout(scrollT);
        scrollT = setTimeout(() => scheduleScan(extractPosts, 350), 100);
      },
      { passive: true }
    );

    const obs = new MutationObserver(() => {
      if (!isAllowedPath()) {
        clearAllMarks();
        return;
      }
      scheduleScan(extractPosts, 600);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });

    // LinkedIn/X are SPAs — path changes without reload
    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        state.processed = new WeakSet();
        state.savedKeys = new Set();
        clearAllMarks();
        tick();
      }
    }, 600);

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[Store.SETTINGS_KEY]) {
        state.settings = {
          ...Store.DEFAULT_SETTINGS,
          ...changes[Store.SETTINGS_KEY].newValue,
        };
        if (isAllowedPath()) scheduleScan(extractPosts, 150);
      }
      if (changes[Store.KEY]) {
        state.memory = changes[Store.KEY].newValue || [];
      }
    });

    chrome.runtime.sendMessage({ type: "deja:ready", site }).catch(() => {});
  }

  self.DejaContent = { start, handlePost, scheduleScan, state };
})();
