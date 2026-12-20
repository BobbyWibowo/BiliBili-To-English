(function () {
  const ROOT = (window.BTE = window.BTE || {});
  const INLINE_CONFIDENCE = 0.8;
  const GROUP_ORDER = ["characters", "nameParts", "elements", "reactions", "nations", "npcs", "generic"];
  const GAMES = ROOT.HoyoverseGlossaryData || {};
  const GAME_PRIORITY = ["genshin", "honkaiStarRail", "zenlessZoneZero", "petitPlanet"];
  const GAME_ORDER = GAME_PRIORITY.filter((gameId) => GAMES[gameId]).concat(
    Object.keys(GAMES).filter((gameId) => !GAME_PRIORITY.includes(gameId))
  );

  function normalizeNfc(value) {
    const text = String(value || "");
    if (!text || !/[\u0080-\uffff]/.test(text)) return text;
    const normalized = text.normalize("NFC");
    return normalized === text ? text : normalized;
  }

  GAME_ORDER.forEach((gameId) => {
    const game = GAMES[gameId];
    Object.keys(game.groups).forEach((group) => {
      game.groups[group] = game.groups[group].map(([zh, en, confidence]) => [
        normalizeNfc(zh),
        normalizeNfc(en),
        confidence,
      ]);
    });
  });

  const TOKEN_ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ";
  const TOKEN_LENGTH = 8;
  const PROTECTED_TOKEN_RE = /BTG[BCDFGHJKLMNPQRSTVWXYZ]{8}/gi;
  let INDEX = null;

  function hash32(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function encodeToken(value) {
    let out = "";
    let remaining = value >>> 0;
    for (let index = 0; index < TOKEN_LENGTH; index += 1) {
      out = TOKEN_ALPHABET.charAt(remaining % TOKEN_ALPHABET.length) + out;
      remaining = Math.floor(remaining / TOKEN_ALPHABET.length);
    }
    return out;
  }

  function ensureIndex() {
    if (INDEX) return INDEX;
    const ALL = [];
    const BY_NAME = new Map();
    const INLINE_BY_NAME = new Map();
    GAME_ORDER.forEach((gameId) => {
      const game = GAMES[gameId];
      const groupNames = GROUP_ORDER.concat(
        Object.keys(game.groups).filter((group) => !GROUP_ORDER.includes(group))
      );
      groupNames.forEach((group) => {
        const rows = game.groups[group];
        if (!rows) return;
        rows.forEach(([zh, en, confidence]) => {
          ALL.push([zh, en, confidence, group, gameId]);
          // Priority is first-game-wins for duplicate Chinese keys: Genshin > HSR > ZZZ > Petit Planet.
          if (BY_NAME.has(zh)) return;
          BY_NAME.set(zh, { en, confidence, gameId, group });
          if (confidence >= INLINE_CONFIDENCE) INLINE_BY_NAME.set(zh, en);
        });
      });
    });
    const INLINE = Array.from(INLINE_BY_NAME.keys()).sort(
      (a, b) => Array.from(b).length - Array.from(a).length || a.localeCompare(b, "zh")
    );
    const TOKEN_BY_ZH = new Map();
    const EN_BY_TOKEN = new Map();
    const usedTokens = new Set();
    INLINE.forEach((zh) => {
      const en = INLINE_BY_NAME.get(zh);
      let salt = 0;
      let token = "";
      do {
        token = `BTG${encodeToken(hash32(`${zh}\u0000${en}\u0000${salt}`))}`;
        salt += 1;
      } while (usedTokens.has(token));
      usedTokens.add(token);
      TOKEN_BY_ZH.set(zh, token);
      EN_BY_TOKEN.set(token, en);
    });
    const INLINE_TRIE_ROOT = { children: new Map(), entry: null };
    INLINE.forEach((zh) => {
      let node = INLINE_TRIE_ROOT;
      for (const char of zh) {
        const codePoint = char.codePointAt(0);
        let child = node.children.get(codePoint);
        if (!child) {
          child = { children: new Map(), entry: null };
          node.children.set(codePoint, child);
        }
        node = child;
      }
      node.entry = { en: INLINE_BY_NAME.get(zh), token: TOKEN_BY_ZH.get(zh) };
    });
    const INLINE_START_CODES = new Uint8Array(0x10000);
    const INLINE_START_ASTRAL = new Set();
    INLINE.forEach((zh) => {
      const codePoint = zh.codePointAt(0);
      if (codePoint < 0x10000) INLINE_START_CODES[codePoint] = 1;
      else INLINE_START_ASTRAL.add(codePoint);
    });
    INDEX = {
      ALL,
      BY_NAME,
      INLINE_BY_NAME,
      INLINE,
      TOKEN_BY_ZH,
      EN_BY_TOKEN,
      INLINE_TRIE_ROOT,
      INLINE_START_CODES,
      INLINE_START_ASTRAL,
    };
    return INDEX;
  }

  function baseLanguage(value) {
    return String(value || "").trim().toLowerCase().split(/[-_]/)[0];
  }

  function isEnglishTarget(value) {
    return baseLanguage(value) === "en";
  }

  function normalizeKey(text) {
    return normalizeNfc(String(text || "").trim());
  }

  function exact(text) {
    const key = normalizeKey(text);
    if (!key) return null;
    const hit = ensureIndex().BY_NAME.get(key);
    return hit ? hit.en : null;
  }

  const ENVELOPE_PAIRS = [
    ["（", "）"],
    ["(", ")"],
    ["「", "」"],
    ["『", "』"],
    ["《", "》"],
    ["【", "】"],
    ["[", "]"],
    ["“", "”"],
    ['"', '"'],
    ["‘", "’"],
    ["'", "'"],
  ];
  const ENVELOPE_TERMINAL_RE = /[。.!！?？…]+$/;

  function exactEnvelope(text) {
    const source = normalizeNfc(String(text || ""));
    if (!source || source.includes("\n") || source.includes("\r")) return null;
    let working = source;
    let wrapped = false;
    let outer = "";
    const outerMatch = working.match(ENVELOPE_TERMINAL_RE);
    if (outerMatch) {
      outer = outerMatch[0];
      working = working.slice(0, -outer.length);
      wrapped = true;
    }
    let open = "";
    let close = "";
    for (const [left, right] of ENVELOPE_PAIRS) {
      if (working.length <= left.length + right.length) continue;
      if (working.startsWith(left) && working.endsWith(right)) {
        open = left;
        close = right;
        working = working.slice(left.length, -right.length);
        wrapped = true;
        break;
      }
    }
    let inner = "";
    if (open) {
      const innerMatch = working.match(ENVELOPE_TERMINAL_RE);
      if (innerMatch) {
        inner = innerMatch[0];
        working = working.slice(0, -inner.length);
      }
    }
    if (!wrapped || !working) return null;
    const hit = ensureIndex().BY_NAME.get(working);
    if (!hit) return null;
    return `${open}${hit.en}${inner}${close}${outer}`;
  }

  function confidence(text) {
    const hit = ensureIndex().BY_NAME.get(normalizeKey(text));
    return hit ? hit.confidence : 0;
  }

  function isInline(text) {
    const hit = ensureIndex().BY_NAME.get(normalizeKey(text));
    return !!(hit && hit.confidence >= INLINE_CONFIDENCE);
  }

  function replaceInline(text, targetLanguage, render) {
    if (!isEnglishTarget(targetLanguage)) return { text: String(text || ""), applied: false };
    let out = normalizeNfc(String(text || ""));
    if (!out) return { text: out, applied: false };
    const { INLINE, INLINE_TRIE_ROOT, INLINE_START_CODES, INLINE_START_ASTRAL } = ensureIndex();
    if (!INLINE.length) return { text: out, applied: false };
    const parts = [];
    let applied = false;
    let last = 0;
    let index = 0;
    while (index < out.length) {
      const codePoint = out.codePointAt(index);
      const step = codePoint > 0xffff ? 2 : 1;
      const startsTerm = codePoint < 0x10000
        ? INLINE_START_CODES[codePoint] === 1
        : INLINE_START_ASTRAL.has(codePoint);
      if (!startsTerm) {
        index += step;
        continue;
      }
      let node = INLINE_TRIE_ROOT;
      let matched = null;
      let end = index;
      let probe = index;
      while (probe < out.length) {
        const current = out.codePointAt(probe);
        node = node.children.get(current);
        if (!node) break;
        probe += current > 0xffff ? 2 : 1;
        if (node.entry) {
          matched = node.entry;
          end = probe;
        }
      }
      if (matched) {
        parts.push(out.slice(last, index), " ", render(matched), " ");
        last = end;
        index = end;
        applied = true;
      } else {
        index += step;
      }
    }
    if (parts.length) {
      if (last < out.length) parts.push(out.slice(last));
      out = parts.join("");
    }
    return {
      applied,
      text: normalizeNfc(
        out
          .replace(/[ \t]{2,}/g, " ")
          .replace(/[ \t]+\n/g, "\n")
          .replace(/\n[ \t]+/g, "\n")
          .replace(/^[ \t]+|[ \t]+$/g, "")
      ),
    };
  }

  function inline(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.en).text;
  }

  function inlineProtected(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.token).text;
  }

  function inlineProtectedInfo(text, targetLanguage) {
    return replaceInline(text, targetLanguage, (entry) => entry.token);
  }

  function tokensIn(text) {
    const found = new Map();
    String(text || "").replace(PROTECTED_TOKEN_RE, (match) => {
      const token = match.toUpperCase();
      found.set(token, (found.get(token) || 0) + 1);
      return match;
    });
    return found;
  }

  function restore(text) {
    const source = normalizeNfc(String(text || ""));
    if (!tokensIn(source).size) return source;
    const { EN_BY_TOKEN } = ensureIndex();
    return source.replace(
      PROTECTED_TOKEN_RE,
      (match) => EN_BY_TOKEN.get(match.toUpperCase()) || match
    );
  }

  function stripProtectedTokens(text) {
    return String(text || "").replace(PROTECTED_TOKEN_RE, " ");
  }

  function missingTokens(source, output) {
    const expected = tokensIn(source);
    if (!expected.size) return false;
    const actual = tokensIn(output);
    for (const [token, count] of expected) {
      if ((actual.get(token) || 0) < count) return true;
    }
    return false;
  }

  ROOT.HoyoverseGlossary = {
    gameOrder: GAME_ORDER,
    gamePriority: GAME_PRIORITY,
    games: GAMES,
    inlineConfidence: INLINE_CONFIDENCE,
    get entries() {
      return ensureIndex().ALL;
    },
    get indexed() {
      return INDEX !== null;
    },
    exact,
    exactEnvelope,
    confidence,
    isInline,
    inline,
    inlineProtected,
    inlineProtectedInfo,
    restore,
    stripProtectedTokens,
    missingTokens,
    isEnglishTarget,
  };
})();
