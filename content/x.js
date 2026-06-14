/**
 * X / Twitter feed extraction.
 */
(function () {
  "use strict";

  function visibleText(el) {
    if (!el) return "";
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function isFeed() {
    const p = location.pathname || "";
    return (
      p === "/home" ||
      p === "/" ||
      p.startsWith("/home") ||
      p.startsWith("/search") ||
      p.startsWith("/i/") ||
      /^\/[^/]+$/.test(p) // profile timeline has posts
    );
  }

  function extractPosts() {
    // still allow profile timelines (real tweets), skip settings etc.
    if (
      /\/(settings|messages|compose|i\/flow)/i.test(location.pathname || "")
    ) {
      return [];
    }

    const out = [];
    const seen = new Set();
    let articles = document.querySelectorAll('article[data-testid="tweet"]');
    if (!articles.length) articles = document.querySelectorAll("article");

    for (const article of articles) {
      const textNodes = article.querySelectorAll('[data-testid="tweetText"]');
      let text = Array.from(textNodes)
        .map(visibleText)
        .filter(Boolean)
        .join(" ");
      if (!text || text.length < 40) {
        const lang = article.querySelector("[lang]");
        text = visibleText(lang);
      }
      if (!text || text.length < 40) continue;

      const key = text.slice(0, 100);
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({ node: article, text });
    }
    return out;
  }

  if (self.DejaContent) {
    self.DejaContent.start("x", extractPosts);
  } else {
    console.error("[DEJA] DejaContent missing on X");
  }
})();
