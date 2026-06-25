/**
 * DEJA fingerprints — exact, simhash, template, token jaccard.
 */
(function (global) {
  "use strict";

  const STOP = new Set(
    "the a an and or but to of in on for with is are was were be been being this that it as at by from you your we our they their i me my".split(
      " "
    )
  );

  function normalize(text) {
    if (!text) return "";
    return String(text)
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/@\w+/g, " ")
      .replace(/#\w+/g, " ")
      .replace(/[^a-z0-9\u00c0-\u024f\s]/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokens(text) {
    const n = normalize(text);
    if (!n) return [];
    return n.split(" ").filter((t) => t.length > 1);
  }

  function contentTokens(text) {
    return tokens(text).filter((t) => !STOP.has(t) && t.length > 2);
  }

  function hash32(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function exactKey(text) {
    const n = normalize(text);
    if (n.length < 24) return null;
    return "e:" + hash32(n).toString(16) + ":" + n.length;
  }

  function simhash(text) {
    const n = normalize(text);
    if (n.length < 24) return null;

    const bits = new Array(64).fill(0);
    const features = [];

    for (let i = 0; i < n.length - 2; i++) {
      features.push(n.slice(i, i + 3));
    }
    for (const t of tokens(text)) {
      features.push("w:" + t);
    }
    // word bigrams — better paraphrase structure
    const w = contentTokens(text);
    for (let i = 0; i < w.length - 1; i++) {
      features.push("b:" + w[i] + "_" + w[i + 1]);
    }

    for (const f of features) {
      let h = hash32(f);
      let h2 = hash32(f + "#");
      for (let b = 0; b < 32; b++) {
        bits[b] += h & (1 << b) ? 1 : -1;
        bits[b + 32] += h2 & (1 << b) ? 1 : -1;
      }
    }

    let out = 0n;
    for (let b = 0; b < 64; b++) {
      if (bits[b] > 0) out |= 1n << BigInt(b);
    }
    return out.toString(16).padStart(16, "0");
  }

  function hamming(a, b) {
    if (!a || !b || a.length !== b.length) return 64;
    let x = BigInt("0x" + a) ^ BigInt("0x" + b);
    let c = 0;
    while (x) {
      x &= x - 1n;
      c++;
    }
    return c;
  }

  /**
   * Template: opening structure + length band + rhetorical skeleton.
   * Catches "I rejected $X to…" family posts without exact match.
   */
  function templateSig(text) {
    const words = contentTokens(text);
    if (words.length < 8) return null;

    const openers = words.slice(0, 5);
    const closers = words.slice(-4);
    const mid = words[Math.floor(words.length / 2)] || "";
    const band = Math.min(12, Math.floor(words.length / 4));

    // skeleton: first letters of first 8 content words (structure rhythm)
    const skeleton = words
      .slice(0, 8)
      .map((w) => w[0])
      .join("");

    return (
      "t:" +
      hash32(
        openers.join(" ") +
          "|" +
          band +
          "|" +
          mid +
          "|" +
          closers.join(" ") +
          "|" +
          skeleton
      ).toString(16)
    );
  }

  /** Compact token set for jaccard (top 48 content tokens by position) */
  function tokenSig(text) {
    const w = contentTokens(text).slice(0, 48);
    if (w.length < 6) return null;
    // sorted unique for set compare
    return [...new Set(w)].sort().join(" ");
  }

  function jaccard(sigA, sigB) {
    if (!sigA || !sigB) return 0;
    const a = new Set(sigA.split(" "));
    const b = new Set(sigB.split(" "));
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    const union = a.size + b.size - inter;
    return union ? inter / union : 0;
  }

  global.DejaFingerprint = {
    normalize,
    tokens,
    contentTokens,
    exactKey,
    simhash,
    hamming,
    templateSig,
    tokenSig,
    jaccard,
    hash32,
  };
})(typeof self !== "undefined" ? self : globalThis);
