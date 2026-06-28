/**
 * Classify posts against local memory.
 */
(function (global) {
  "use strict";

  const FP = global.DejaFingerprint;

  const NEAR_DUP_MAX = 14;
  const JACCARD_MIN = 0.42;
  const MIN_AGE_MS = 2 * 60 * 1000;

  function relativeTime(ts) {
    if (!ts) return "earlier";
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    const d = Math.floor(s / 86400);
    if (d === 1) return "yesterday";
    if (d < 14) return d + "d ago";
    if (d < 60) return Math.floor(d / 7) + "w ago";
    return Math.floor(d / 30) + "mo ago";
  }

  function aged(m) {
    return Date.now() - (m.seenAt || 0) >= MIN_AGE_MS;
  }

  function classify(post, memory, sessionTemplates) {
    if (!post || !post.simhash) return { kind: "none" };

    // 1) exact
    if (post.exactKey) {
      const exact = memory.find(
        (m) => m.exactKey === post.exactKey && m.id !== post.id && aged(m)
      );
      if (exact) {
        return {
          kind: "seen",
          label: "seen",
          detail: relativeTime(exact.seenAt),
          matchId: exact.id,
          ageMs: Date.now() - (exact.seenAt || 0),
          confidence: 1,
        };
      }
    }

    // 2) simhash near-dup
    let best = null;
    let bestDist = 65;
    for (const m of memory) {
      if (!m.simhash || m.id === post.id || !aged(m)) continue;
      const d = FP.hamming(post.simhash, m.simhash);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if (best && bestDist <= NEAR_DUP_MAX) {
      return {
        kind: "loop",
        label: "echo",
        detail: relativeTime(best.seenAt),
        distance: bestDist,
        matchId: best.id,
        ageMs: Date.now() - (best.seenAt || 0),
        confidence: 1 - bestDist / 64,
      };
    }

    // 3) token overlap / jaccard (paraphrase-ish without AI)
    if (post.tokenSig) {
      let bestJ = null;
      let bestScore = 0;
      let bestInter = 0;
      const postSet = new Set(post.tokenSig.split(" "));
      for (const m of memory) {
        if (!m.tokenSig || m.id === post.id || !aged(m)) continue;
        const s = FP.jaccard(post.tokenSig, m.tokenSig);
        const mSet = new Set(m.tokenSig.split(" "));
        let inter = 0;
        for (const t of postSet) if (mSet.has(t)) inter++;
        if (s > bestScore) {
          bestScore = s;
          bestJ = m;
          bestInter = inter;
        } else if (inter > bestInter) {
          bestInter = inter;
          bestJ = m;
          bestScore = Math.max(bestScore, s);
        }
      }
      // strong jaccard OR enough shared content words (with loose simhash)
      const hamToBest =
        bestJ && bestJ.simhash && post.simhash
          ? FP.hamming(post.simhash, bestJ.simhash)
          : 64;
      if (
        bestJ &&
        (bestScore >= JACCARD_MIN ||
          (bestInter >= 5 && hamToBest <= 22) ||
          (bestInter >= 6 && bestScore >= 0.28))
      ) {
        return {
          kind: "loop",
          label: "echo",
          detail: relativeTime(bestJ.seenAt),
          score: bestScore,
          matchId: bestJ.id,
          ageMs: Date.now() - (bestJ.seenAt || 0),
          confidence: Math.max(bestScore, bestInter / 12),
          via: "jaccard",
        };
      }
    }

    // 4) template farm
    if (post.templateSig) {
      const localHits = memory.filter(
        (m) => m.templateSig === post.templateSig
      ).length;
      const sessionHits = sessionTemplates.get(post.templateSig) || 0;
      const hits = Math.max(localHits, sessionHits);
      if (hits >= 3) {
        return {
          kind: "template",
          label: "pattern",
          detail: hits + "×",
          hits,
          ageMs: MIN_AGE_MS + 1,
          confidence: Math.min(1, hits / 8),
        };
      }
    }

    return { kind: "none" };
  }

  global.DejaSimilarity = {
    classify,
    relativeTime,
    NEAR_DUP_MAX,
    JACCARD_MIN,
    MIN_AGE_MS,
  };
})(typeof self !== "undefined" ? self : globalThis);
