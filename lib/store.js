/**
 * chrome.storage.local memory + settings.
 */
(function (global) {
  "use strict";

  const KEY = "deja_memory_v1";
  const SETTINGS_KEY = "deja_settings_v1";
  const SESSION_KEY = "deja_session_v1";
  const MAX_ENTRIES = 3000;

  const DEFAULT_SETTINGS = {
    enabled: true,
    consentAccepted: false,
    sites: { linkedin: true, x: true },
    showSeen: true,
    showLoop: true,
    showTemplate: true,
    minTextLength: 40,
    showHud: false,
    density: "balanced", // calm | balanced | loud
    dimPosts: true,
    aiEnabled: false,
    apiKey: "",
    apiBaseUrl: "https://api.openai.com/v1",
    embedModel: "text-embedding-3-small",
  };

  async function getSettings() {
    const res = await chrome.storage.local.get(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(res[SETTINGS_KEY] || {}) };
  }

  async function setSettings(partial) {
    const cur = await getSettings();
    const next = { ...cur, ...partial };
    if (partial.sites) next.sites = { ...cur.sites, ...partial.sites };
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    return next;
  }

  async function getMemory() {
    const res = await chrome.storage.local.get(KEY);
    return res[KEY] || [];
  }

  async function saveEntry(entry) {
    const memory = await getMemory();
    const filtered = entry.exactKey
      ? memory.filter((m) => m.exactKey !== entry.exactKey)
      : memory.slice();

    filtered.push({
      id: entry.id,
      exactKey: entry.exactKey,
      simhash: entry.simhash,
      templateSig: entry.templateSig,
      tokenSig: entry.tokenSig || null,
      site: entry.site,
      seenAt: entry.seenAt || Date.now(),
      len: entry.len || 0,
      embed: entry.embed || null,
    });

    filtered.sort((a, b) => (a.seenAt || 0) - (b.seenAt || 0));
    const trimmed =
      filtered.length > MAX_ENTRIES
        ? filtered.slice(filtered.length - MAX_ENTRIES)
        : filtered;

    await chrome.storage.local.set({ [KEY]: trimmed });
    return trimmed;
  }

  async function clearMemory() {
    await chrome.storage.local.set({ [KEY]: [] });
  }

  async function stats() {
    const memory = await getMemory();
    const bySite = { linkedin: 0, x: 0, other: 0 };
    for (const m of memory) {
      if (m.site === "linkedin") bySite.linkedin++;
      else if (m.site === "x") bySite.x++;
      else bySite.other++;
    }
    return {
      total: memory.length,
      bySite,
      oldest: memory[0]?.seenAt || null,
      newest: memory[memory.length - 1]?.seenAt || null,
    };
  }

  async function bumpSession(kind) {
    const res = await chrome.storage.local.get(SESSION_KEY);
    const s = res[SESSION_KEY] || {
      started: Date.now(),
      saved: 0,
      marked: 0,
      byKind: { seen: 0, loop: 0, template: 0 },
    };
    // reset session if > 12h
    if (Date.now() - (s.started || 0) > 12 * 3600 * 1000) {
      s.started = Date.now();
      s.saved = 0;
      s.marked = 0;
      s.byKind = { seen: 0, loop: 0, template: 0 };
    }
    if (kind === "saved") s.saved += 1;
    if (kind === "seen" || kind === "loop" || kind === "template") {
      s.marked += 1;
      s.byKind[kind] = (s.byKind[kind] || 0) + 1;
    }
    await chrome.storage.local.set({ [SESSION_KEY]: s });
    return s;
  }

  async function getSession() {
    const res = await chrome.storage.local.get(SESSION_KEY);
    return (
      res[SESSION_KEY] || {
        started: Date.now(),
        saved: 0,
        marked: 0,
        byKind: { seen: 0, loop: 0, template: 0 },
      }
    );
  }

  global.DejaStore = {
    KEY,
    SETTINGS_KEY,
    SESSION_KEY,
    DEFAULT_SETTINGS,
    MAX_ENTRIES,
    getSettings,
    setSettings,
    getMemory,
    saveEntry,
    clearMemory,
    stats,
    bumpSession,
    getSession,
  };
})(typeof self !== "undefined" ? self : globalThis);
