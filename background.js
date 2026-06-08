/**
 * DEJA service worker — stats + optional embedding proxy.
 */

const STATS_KEY = "deja_runtime_stats_v1";
const SETTINGS_KEY = "deja_settings_v1";
const CACHE_KEY = "deja_embed_cache_v1";
const MAX_CACHE = 500;

async function bump(kind, site) {
  const res = await chrome.storage.local.get(STATS_KEY);
  const s = res[STATS_KEY] || {
    badges: 0,
    byKind: { seen: 0, loop: 0, template: 0 },
    bySite: { linkedin: 0, x: 0 },
  };
  s.badges += 1;
  if (s.byKind[kind] != null) s.byKind[kind] += 1;
  if (s.bySite[site] != null) s.bySite[site] += 1;
  await chrome.storage.local.set({ [STATS_KEY]: s });
}

function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

async function getSettings() {
  const res = await chrome.storage.local.get(SETTINGS_KEY);
  return res[SETTINGS_KEY] || {};
}

async function embedText(text) {
  const settings = await getSettings();
  if (!settings.aiEnabled || !settings.apiKey) {
    return { ok: false, error: "ai off" };
  }

  const model = settings.embedModel || "text-embedding-3-small";
  const base = (settings.apiBaseUrl || "https://api.openai.com/v1").replace(
    /\/$/,
    ""
  );
  const input = String(text || "").slice(0, 1600);
  const cacheKey = model + ":" + hash32(input);

  const bag = await chrome.storage.local.get(CACHE_KEY);
  const cache = bag[CACHE_KEY] || {};
  if (cache[cacheKey]) {
    return { ok: true, embedding: cache[cacheKey], cached: true };
  }

  const res = await fetch(base + "/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + settings.apiKey,
    },
    body: JSON.stringify({ model, input }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      error: "HTTP " + res.status + " " + errText.slice(0, 140),
    };
  }

  const data = await res.json();
  const embedding = data.data && data.data[0] && data.data[0].embedding;
  if (!embedding) return { ok: false, error: "no embedding" };

  cache[cacheKey] = embedding;
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHE) {
    for (const k of keys.slice(0, keys.length - MAX_CACHE)) delete cache[k];
  }
  await chrome.storage.local.set({ [CACHE_KEY]: cache });
  return { ok: true, embedding, cached: false };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "deja:badge") {
    bump(msg.kind, msg.site).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "deja:ready") {
    sendResponse({ ok: true, v: "1.0.0" });
    return false;
  }
  if (msg.type === "deja:embed") {
    embedText(msg.text)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "deja:testAi") {
    embedText("DEJA connection test.")
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.local.set({
      deja_settings_v1: {
        enabled: true,
        consentAccepted: false,
        sites: { linkedin: true, x: true },
        showSeen: true,
        showLoop: true,
        showTemplate: true,
        minTextLength: 40,
        showHud: false,
        density: "balanced",
        dimPosts: true,
        aiEnabled: false,
        apiKey: "",
        apiBaseUrl: "https://api.openai.com/v1",
        embedModel: "text-embedding-3-small",
      },
    });
  }
});
