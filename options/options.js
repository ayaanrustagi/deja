(async function () {
  "use strict";

  const Store = self.DejaStore;
  const $ = (id) => document.getElementById(id);

  $("max-entries").textContent = String(Store.MAX_ENTRIES);

  async function refreshMeta() {
    const s = await Store.stats();
    $("memory-meta").textContent = [
      s.total + " fingerprints",
      s.bySite.linkedin + " LinkedIn",
      s.bySite.x + " X",
    ].join(" · ");
  }

  async function boot() {
    const settings = await Store.getSettings();
    $("min-len").value = settings.minTextLength || 28;
    $("show-hud").checked = !!settings.showHud;
    $("ai-enabled").checked = !!settings.aiEnabled;
    $("api-key").value = settings.apiKey || "";
    $("api-base").value = settings.apiBaseUrl || "https://api.openai.com/v1";
    $("embed-model").value = settings.embedModel || "text-embedding-3-small";
    await refreshMeta();
  }

  $("btn-clear").addEventListener("click", async () => {
    if (!confirm("Clear all local fingerprints?")) return;
    await Store.clearMemory();
    await chrome.storage.local.set({
      deja_runtime_stats_v1: {
        badges: 0,
        byKind: { seen: 0, loop: 0, template: 0 },
        bySite: { linkedin: 0, x: 0 },
      },
      deja_embed_cache_v1: {},
    });
    await refreshMeta();
    $("status").textContent = "memory cleared";
  });

  $("btn-save").addEventListener("click", async () => {
    const n = Math.max(20, Math.min(200, Number($("min-len").value) || 28));
    await Store.setSettings({
      minTextLength: n,
      showHud: $("show-hud").checked,
    });
    $("min-len").value = n;
    $("status").textContent = "saved";
  });

  $("btn-save-ai").addEventListener("click", async () => {
    const aiEnabled = $("ai-enabled").checked;
    const apiKey = ($("api-key").value || "").trim();
    const apiBaseUrl = ($("api-base").value || "https://api.openai.com/v1").trim();
    const embedModel = ($("embed-model").value || "text-embedding-3-small").trim();

    if (aiEnabled && !apiKey) {
      $("ai-status").textContent = "add an API key or turn AI off";
      return;
    }

    // request optional host if custom base
    try {
      if (apiBaseUrl && !apiBaseUrl.includes("api.openai.com")) {
        const u = new URL(apiBaseUrl);
        const origin = u.origin + "/*";
        await chrome.permissions.request({ origins: [origin] });
      }
    } catch (_) {
      /* user denied — OpenAI default still works */
    }

    await Store.setSettings({
      aiEnabled,
      apiKey,
      apiBaseUrl,
      embedModel,
    });
    $("ai-status").textContent = aiEnabled
      ? "AI on — semantic echoes enabled"
      : "AI off — local only";
  });

  $("btn-test-ai").addEventListener("click", async () => {
    $("ai-status").textContent = "testing…";
    // persist current form first
    await Store.setSettings({
      aiEnabled: true,
      apiKey: ($("api-key").value || "").trim(),
      apiBaseUrl: ($("api-base").value || "https://api.openai.com/v1").trim(),
      embedModel: ($("embed-model").value || "text-embedding-3-small").trim(),
    });
    $("ai-enabled").checked = true;

    chrome.runtime.sendMessage({ type: "deja:testAi" }, (r) => {
      if (chrome.runtime.lastError) {
        $("ai-status").textContent = chrome.runtime.lastError.message;
        return;
      }
      if (r && r.ok) {
        $("ai-status").textContent = r.cached
          ? "ok (cached)"
          : "ok — embeddings work";
      } else {
        $("ai-status").textContent = "failed: " + ((r && r.error) || "unknown");
      }
    });
  });

  boot();
})();
