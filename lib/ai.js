/**
 * Optional AI layer — OFF unless user pastes an API key.
 * Uses OpenAI-compatible embeddings for better near-dup (not "AI detector").
 */
(function (global) {
  "use strict";

  const CACHE_KEY = "deja_embed_cache_v1";
  const MAX_CACHE = 400;

  function cosine(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (!na || !nb) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  async function getCache() {
    const res = await chrome.storage.local.get(CACHE_KEY);
    return res[CACHE_KEY] || {};
  }

  async function setCache(map) {
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHE) {
      // drop oldest-ish arbitrary slice
      const keep = keys.slice(-MAX_CACHE);
      const next = {};
      for (const k of keep) next[k] = map[k];
      map = next;
    }
    await chrome.storage.local.set({ [CACHE_KEY]: map });
  }

  /**
   * @param {string} text
   * @param {{apiKey:string, baseUrl?:string, model?:string}} cfg
   */
  async function embed(text, cfg) {
    if (!cfg || !cfg.apiKey || !text) return null;

    const model = cfg.model || "text-embedding-3-small";
    const base = (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
    const input = String(text).slice(0, 2000);
    const cacheKey =
      model + ":" + (global.DejaFingerprint ? global.DejaFingerprint.hash32(input).toString(16) : input.length);

    const cache = await getCache();
    if (cache[cacheKey]) return cache[cacheKey];

    const res = await fetch(base + "/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + cfg.apiKey,
      },
      body: JSON.stringify({ model, input }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error("embed " + res.status + " " + errText.slice(0, 120));
    }

    const data = await res.json();
    const vec = data.data && data.data[0] && data.data[0].embedding;
    if (!vec) return null;

    // store compact
    cache[cacheKey] = vec;
    await setCache(cache);
    return vec;
  }

  /**
   * Compare post text to recent memory entries that stored embed vectors.
   * Returns { kind:'loop', label:'echo', ... } if cosine high.
   */
  async function classifySemantic(text, memory, cfg) {
    if (!cfg || !cfg.apiKey || !cfg.aiEnabled) return null;
    try {
      const vec = await embed(text, cfg);
      if (!vec) return null;

      let best = null;
      let bestScore = 0;
      for (const m of memory) {
        if (!m.embed || !m.embed.length) continue;
        const ageMs = Date.now() - (m.seenAt || 0);
        if (ageMs < 2 * 60 * 1000) continue;
        const s = cosine(vec, m.embed);
        if (s > bestScore) {
          bestScore = s;
          best = m;
        }
      }

      // high threshold — only clear semantic echoes
      if (best && bestScore >= 0.88) {
        return {
          kind: "loop",
          label: "echo",
          detail: global.DejaSimilarity
            ? global.DejaSimilarity.relativeTime(best.seenAt)
            : "earlier",
          score: bestScore,
          ageMs: Date.now() - (best.seenAt || 0),
          matchId: best.id,
          via: "ai",
        };
      }

      return { embed: vec, score: bestScore };
    } catch (e) {
      console.warn("[DEJA] AI embed failed", e);
      return { error: e.message };
    }
  }

  global.DejaAI = {
    embed,
    cosine,
    classifySemantic,
  };
})(typeof self !== "undefined" ? self : globalThis);
