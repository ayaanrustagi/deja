/**
 * LinkedIn feed extraction — structure-first, class-names last.
 * LinkedIn churns BEM classes; reaction bars + /in/ links are stabler.
 */
(function () {
  "use strict";

  function visibleText(el) {
    if (!el) return "";
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  /** querySelectorAll that also walks open shadow roots */
  function queryDeep(root, selector) {
    const out = [];
    const visit = (node) => {
      if (!node) return;
      try {
        if (node.querySelectorAll) {
          node.querySelectorAll(selector).forEach((el) => out.push(el));
        }
      } catch (_) {}
      const all = node.querySelectorAll ? node.querySelectorAll("*") : [];
      for (const el of all) {
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(root || document);
    return out;
  }

  function cleanPostText(raw) {
    if (!raw) return "";
    return raw
      .replace(
        /\b(Like|Comment|Repost|Send|Follow|Connect|Message|Celebrate|Support|Love|Insightful|Funny|Promote|Apply|View|Translate|see more|…more|more)\b/gi,
        " "
      )
      .replace(/\b\d+\s*(reactions?|comments?|reposts?)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1800);
  }

  /** Walk up from a node to a reasonable post-sized container */
  function climbToCard(start, maxUp) {
    let node = start;
    let best = null;
    for (let i = 0; i < (maxUp || 14) && node && node !== document.body; i++) {
      if (node.nodeType === 1) {
        const t = visibleText(node);
        const len = t.length;
        // post-sized: not the whole feed, not a tiny chip
        if (len >= 60 && len <= 6000) {
          const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
          if (!rect || (rect.height > 40 && rect.height < 2200)) {
            best = node;
            // prefer nodes that look like update roots
            const urn = node.getAttribute && node.getAttribute("data-urn");
            if (urn && /activity|ugcPost|groupPost|share/i.test(urn)) return node;
            if (
              node.tagName === "ARTICLE" ||
              (node.className &&
                String(node.className).match(/feed-shared-update|occludable-update|update-v2/i))
            ) {
              return node;
            }
          }
        }
      }
      node = node.parentElement;
    }
    return best;
  }

  function collectBySelectors() {
    const sels = [
      "div.feed-shared-update-v2",
      "div[data-urn*='activity']",
      "div[data-urn*='ugcPost']",
      "div[data-urn*='groupPost']",
      "div[data-urn*='share']",
      "article.feed-shared-update-v2",
      ".occludable-update",
      "div[data-view-name='feed-full-update']",
      "div[data-view-name='feed-mini-update']",
      "div[data-view-name*='feed'][data-urn]",
      "div[componentkey*='Update']",
      "div[componentkey*='Activity']",
      "div[data-id*='urn:li:activity']",
      "div[data-id*='activity']",
    ];
    const set = new Set();
    for (const sel of sels) {
      try {
        queryDeep(document, sel).forEach((n) => set.add(n));
      } catch (_) {}
    }
    return set;
  }

  /** Stable hook: social action buttons exist on almost every post */
  function collectByActions() {
    const set = new Set();
    const actionSels = [
      'button[aria-label*="React" i]',
      'button[aria-label*="Like" i]',
      'button[aria-label*="Open reactions" i]',
      'button[aria-label*="comment" i]',
      'button[aria-label*="Comment" i]',
      'button[aria-label*="Repost" i]',
      '[data-control-name="like_toggle"]',
      ".social-actions-button",
      "span.reactions-react-button button",
      "div.feed-shared-social-action-bar button",
      // icon-only bars sometimes only have title tooltips
      'button[class*="react"]',
      'button[class*="social"]',
    ];

    for (const sel of actionSels) {
      try {
        queryDeep(document, sel).forEach((btn) => {
          const card = climbToCard(btn, 18);
          if (card) set.add(card);
        });
      } catch (_) {}
    }
    return set;
  }

  /** Profile links in the feed often sit at the top of a post */
  function collectByProfileLinks() {
    const set = new Set();
    const main =
      document.querySelector("main") ||
      document.querySelector('[role="main"]') ||
      document.body;

    const links = queryDeep(main, 'a[href*="/in/"]');
    for (const a of links) {
      if (a.closest && a.closest("header, nav, aside, footer")) continue;
      const href = a.getAttribute("href") || "";
      if (/\/in\//.test(href)) {
        const card = climbToCard(a, 14);
        if (card) set.add(card);
      }
    }
    return set;
  }

  /** Nuclear: any mid-size block in the viewport that looks like a post */
  function collectNuclear() {
    const set = new Set();
    const main =
      document.querySelector("main") ||
      document.querySelector('[role="main"]') ||
      document.body;

    const all = main.querySelectorAll("div");
    const vh = window.innerHeight || 800;
    let checked = 0;
    for (const n of all) {
      if (++checked > 2500) break;
      const r = n.getBoundingClientRect();
      // near viewport, post-like height
      if (r.bottom < -100 || r.top > vh + 200) continue;
      if (r.height < 90 || r.height > 1800) continue;
      if (r.width < 280) continue;

      const t = visibleText(n);
      if (t.length < 80 || t.length > 4500) continue;

      // must look like a feed item, not the whole column
      const hasPerson =
        /\/in\//.test(n.innerHTML.slice(0, 5000)) ||
        !!n.querySelector('a[href*="/in/"]');
      const hasSocial =
        /\b(Like|Comment|Repost|React|Send)\b/i.test(t) ||
        !!n.querySelector("button");

      if (hasPerson && hasSocial) set.add(n);
    }
    return set;
  }

  /** Last resort: large blocks inside main feed scroller */
  function collectBySize() {
    const set = new Set();
    const roots = [
      document.querySelector(".scaffold-finite-scroll__content"),
      document.querySelector("main .feed-outlet"),
      document.querySelector("main"),
      document.querySelector('[role="main"]'),
    ].filter(Boolean);

    const root = roots[0] || document.body;
    const kids = root.querySelectorAll(
      ":scope > div, :scope > ul > li, div[data-id], div[data-urn]"
    );
    kids.forEach((n) => {
      const t = visibleText(n);
      if (t.length >= 80 && t.length <= 5000) {
        const r = n.getBoundingClientRect();
        if (r.height > 80 && r.height < 2000) set.add(n);
      }
    });

    root.querySelectorAll("[data-urn]").forEach((n) => {
      const urn = n.getAttribute("data-urn") || "";
      if (/urn:li:|activity|ugcPost|share/i.test(urn)) set.add(n);
    });

    // data-id variants LinkedIn uses
    root.querySelectorAll("[data-id]").forEach((n) => {
      const id = n.getAttribute("data-id") || "";
      if (/urn:li:|activity/i.test(id)) set.add(n);
    });

    return set;
  }

  function isFeedContext() {
    const p = location.pathname || "";
    // STRICT: only real feeds / post surfaces — never /in/ profiles
    if (p === "/feed" || p.startsWith("/feed/")) return true;
    if (p.startsWith("/search/results/content")) return true;
    if (/\/in\/[^/]+\/recent-activity/i.test(p)) return true;
    if (p.includes("/feed/update/")) return true;
    // single post URLs sometimes look like /posts/slug
    if (/^\/posts\//i.test(p)) return true;
    return false;
  }

  function isProfileChrome(card, text) {
    if (!card) return true;
    const t = (text || visibleText(card) || "").toLowerCase();

    // profile sections that are NOT posts
    if (
      /\b(honors?\s*&\s*awards?|honors and awards|interests|experience|education|licenses?|certifications?|skills|about|contact info|verify in|open to|add section|enhance profile|show all \d+|associated with|issued by|followers)\b/i.test(
        t
      )
    ) {
      return true;
    }

    if (
      card.closest &&
      card.closest(
        ".pv-top-card, .profile-top-card, .scaffold-layout__aside, header.global-nav, nav, aside, section.artdeco-card"
      )
    ) {
      // allow only if it's clearly a feed update card
      if (!card.closest(".feed-shared-update-v2, .occludable-update, [data-urn*='activity']")) {
        return true;
      }
    }

    const cls = String(card.className || "");
    if (/top-card|profile-card|identity|pv-text|pvs-list|artdeco-card/i.test(cls)) {
      if (!/feed-shared-update|occludable-update/i.test(cls)) return true;
    }

    return false;
  }

  function looksLikePost(card, text) {
    if (!text || text.length < 40) return false;
    if (isProfileChrome(card, text)) return false;

    // HARD REQUIREMENT: feed activity urn OR social action bar
    const urn =
      (card.getAttribute &&
        (card.getAttribute("data-urn") || card.getAttribute("data-id"))) ||
      "";
    const hasUrn = /activity|ugcPost|groupPost|share/i.test(urn);
    const cls = String(card.className || "");
    const hasFeedClass = /feed-shared-update|occludable-update/i.test(cls);
    const hasSocial = !!card.querySelector(
      'button[aria-label*="React" i], button[aria-label*="Like" i], button[aria-label*="Comment" i], button[aria-label*="Repost" i], .feed-shared-social-action-bar, .social-actions-button'
    );

    // profile cards can have buttons — demand feed signals
    return (hasUrn || hasFeedClass) && hasSocial && text.length >= 50;
  }

  function extractBody(card) {
    const preferred = [
      ".feed-shared-update-v2__description",
      ".update-components-update-v2__commentary",
      ".feed-shared-inline-show-more-text",
      ".update-components-text",
      "div.update-components-text",
      ".break-words",
      "span.break-words",
      "[data-test-id='main-feed-activity-card__commentary']",
      ".feed-shared-text",
    ];

    for (const sel of preferred) {
      try {
        const nodes = card.querySelectorAll(sel);
        let best = "";
        for (const el of nodes) {
          if (el.closest && el.closest(".update-components-actor, .feed-shared-actor"))
            continue;
          const t = cleanPostText(visibleText(el));
          if (t.length > best.length && t.length >= 20) best = t;
        }
        if (best.length >= 20) return best;
      } catch (_) {}
    }

    let best = "";
    try {
      card.querySelectorAll("span[dir='ltr'], p, span.break-words").forEach((el) => {
        if (el.closest("button, nav, header")) return;
        const t = cleanPostText(visibleText(el));
        if (t.length > best.length && t.length >= 20 && t.length < 2000) best = t;
      });
    } catch (_) {}
    if (best.length >= 20) return best;

    return cleanPostText(visibleText(card));
  }

  function extractPosts() {
    // never mark profile headers / jobs / messaging
    if (!isFeedContext()) {
      try {
        chrome.storage.local.set({
          deja_li_debug_v1: {
            at: Date.now(),
            skipped: true,
            reason: "not-feed",
            path: location.pathname,
          },
        });
      } catch (_) {}
      return [];
    }

    const bySel = collectBySelectors();
    const byAct = collectByActions();
    // profile-link climbing is noisy — only as backup on feed
    const byProf = collectByProfileLinks();
    const bySize = collectBySize();

    const merged = new Set();
    for (const n of bySel) merged.add(n);
    for (const n of byAct) merged.add(n);
    if (merged.size < 3) {
      for (const n of byProf) merged.add(n);
      for (const n of bySize) merged.add(n);
    }
    if (merged.size < 2) {
      for (const n of collectNuclear()) merged.add(n);
    }

    const list = Array.from(merged);
    const filtered = list.filter((node) => {
      return !list.some((other) => other !== node && other.contains(node));
    });
    const cards = filtered.length ? filtered : list;

    const out = [];
    const seenText = new Set();
    const debugSample = [];

    for (const card of cards) {
      const text = extractBody(card);
      if (debugSample.length < 6) {
        debugSample.push({
          tag: card.tagName,
          urn: (card.getAttribute && card.getAttribute("data-urn")) || "",
          textLen: (text || "").length,
          textPreview: (text || "").slice(0, 60),
          junk: isProfileChrome(card, text),
          posty: looksLikePost(card, text),
        });
      }

      if (!looksLikePost(card, text)) continue;

      const key = text.slice(0, 100);
      if (seenText.has(key)) continue;
      seenText.add(key);

      out.push({
        node: card,
        text,
        // placement handled by shared placeBadge (top-right)
      });
    }

    try {
      chrome.storage.local.set({
        deja_li_debug_v1: {
          at: Date.now(),
          path: location.pathname,
          selectorCards: bySel.size,
          actionCards: byAct.size,
          profileCards: byProf.size,
          sizeCards: bySize.size,
          merged: merged.size,
          filtered: cards.length,
          out: out.length,
          sample: debugSample,
        },
      });
    } catch (_) {}

    return out;
  }

  if (self.DejaContent) {
    self.DejaContent.start("linkedin", extractPosts, {
      isAllowedPath: isFeedContext,
    });
  } else {
    console.error("[DEJA] DejaContent missing on LinkedIn");
  }
})();


