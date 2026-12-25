(function () {
  const ROOT = (window.BTE = window.BTE || {});
  const SCHEMA = "bte-glossary";
  const SCHEMA_VERSION = 1;
  const INLINE_CONFIDENCE = 0.8;
  const STORAGE_KEY = "bteGlossariesV1";
  const SUPPORTED_TARGET_LANGUAGES = Object.freeze([
    "en",
    "es",
    "fr",
    "id",
    "ja",
    "ko",
    "pt",
    "ru",
    "th",
    "vi",
  ]);
  const MAX_GLOSSARIES = 50;
  const MAX_ENTRIES_PER_GLOSSARY = 10000;
  const MAX_TOTAL_ENTRIES = 50000;
  const MAX_ID_LENGTH = 80;
  const MAX_NAME_LENGTH = 120;
  const MAX_SOURCE_LENGTH = 500;
  const MAX_TARGET_LENGTH = 2000;
  const MAX_GROUP_LENGTH = 80;

  const TOKEN_ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ";
  const TOKEN_LENGTH = 8;
  const PROTECTED_TOKEN_RE = /BTG[BCDFGHJKLMNPQRSTVWXYZ]{8}/gi;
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

  let CURRENT = [];
  let CURRENT_FINGERPRINT = "[]";
  let CURRENT_REVISION = hash32("[]").toString(36);
  let INDEX = null;

  function normalizeNfc(value) {
    const text = String(value || "");
    if (!text || !/[\u0080-\uffff]/.test(text)) return text;
    const normalized = text.normalize("NFC");
    return normalized === text ? text : normalized;
  }

  function baseLanguage(value) {
    return String(value || "").trim().toLowerCase().split(/[-_]/)[0];
  }

  function normalizeTargetLanguage(value) {
    const base = baseLanguage(value) || "en";
    if (!SUPPORTED_TARGET_LANGUAGES.includes(base)) {
      throw new Error(`Unsupported target language: ${value}`);
    }
    return base;
  }

  function safeTargetLanguage(value) {
    const base = baseLanguage(value) || "en";
    return SUPPORTED_TARGET_LANGUAGES.includes(base) ? base : "en";
  }

  function hash32(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  function slugify(value) {
    const slug = String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, MAX_ID_LENGTH);
    if (slug) return slug;
    const text = String(value || "").trim();
    return text ? `glossary-${hash32(text).toString(36)}` : "";
  }

  function normalizeId(value, name) {
    if (typeof value === "string" && value.trim()) {
      const trimmed = value.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]*$/.test(trimmed) || trimmed.length > MAX_ID_LENGTH) {
        throw new Error("Invalid glossary id");
      }
      return trimmed;
    }
    const slug = slugify(name);
    if (!slug) throw new Error("Glossary needs an id or name");
    return slug;
  }

  function normalizeKey(text) {
    return normalizeNfc(String(text || "").trim());
  }

  function validateBundle(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Glossary must be a JSON object");
    }
    if (raw.schema !== undefined && raw.schema !== SCHEMA) {
      throw new Error(`Unsupported glossary schema: ${raw.schema}`);
    }
    if (raw.schemaVersion !== undefined && Number(raw.schemaVersion) !== SCHEMA_VERSION) {
      throw new Error(`Unsupported glossary schema version: ${raw.schemaVersion}`);
    }
    if (!Array.isArray(raw.entries)) {
      throw new Error("Glossary entries must be an array");
    }
    if (!raw.entries.length) {
      throw new Error("Glossary has no entries");
    }
    if (raw.entries.length > MAX_ENTRIES_PER_GLOSSARY) {
      throw new Error(`Glossary has too many entries (max ${MAX_ENTRIES_PER_GLOSSARY})`);
    }
    const name =
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name.trim().slice(0, MAX_NAME_LENGTH)
        : typeof raw.id === "string" && raw.id.trim()
          ? raw.id.trim().slice(0, MAX_NAME_LENGTH)
          : "";
    const id = normalizeId(raw.id, name);
    if (!name && !id) throw new Error("Glossary needs a name or id");
    const targetLanguage = normalizeTargetLanguage(raw.targetLanguage);
    const entries = [];
    const seen = new Map();
    raw.entries.forEach((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`Entry ${index + 1} must be an object`);
      }
      if (typeof item.source !== "string" || !item.source.trim()) {
        throw new Error(`Entry ${index + 1} is missing source`);
      }
      if (typeof item.target !== "string" || !item.target.trim()) {
        throw new Error(`Entry ${index + 1} is missing target`);
      }
      const source = normalizeNfc(item.source.trim());
      const target = normalizeNfc(item.target.trim());
      if (source.length > MAX_SOURCE_LENGTH) {
        throw new Error(`Entry ${index + 1} source is too long`);
      }
      if (target.length > MAX_TARGET_LENGTH) {
        throw new Error(`Entry ${index + 1} target is too long`);
      }
      let confidence = 1;
      if (item.confidence !== undefined && item.confidence !== null) {
        confidence = Number(item.confidence);
        if (!Number.isFinite(confidence) || confidence <= 0 || confidence > 1) {
          throw new Error(`Entry ${index + 1} confidence must be between 0 and 1`);
        }
      }
      const group =
        typeof item.group === "string" && item.group.trim()
          ? item.group.trim().slice(0, MAX_GROUP_LENGTH)
          : "";
      const previous = seen.get(source);
      if (previous) {
        if (previous.target !== target || previous.confidence !== confidence) {
          throw new Error(`Conflicting duplicate source at entry ${index + 1}`);
        }
        if (group && !previous.group) previous.group = group;
        return;
      }
      const entry = { source, target, confidence };
      if (group) entry.group = group;
      seen.set(source, entry);
      entries.push(entry);
    });
    return {
      schema: SCHEMA,
      schemaVersion: SCHEMA_VERSION,
      id,
      name: name || id,
      targetLanguage,
      entries,
    };
  }

  function fingerprintOf(list) {
    return JSON.stringify(
      list.map((bundle) => [
        bundle.id,
        bundle.targetLanguage,
        bundle.entries.map((entry) => [entry.source, entry.target, entry.confidence]),
      ])
    );
  }

  function configure(bundles) {
    const normalized = [];
    const seenIds = new Set();
    let total = 0;
    (Array.isArray(bundles) ? bundles : []).forEach((raw) => {
      let bundle;
      try {
        bundle = validateBundle(raw);
      } catch (_error) {
        return;
      }
      if (seenIds.has(bundle.id)) return;
      if (normalized.length >= MAX_GLOSSARIES) return;
      if (total + bundle.entries.length > MAX_TOTAL_ENTRIES) return;
      seenIds.add(bundle.id);
      total += bundle.entries.length;
      normalized.push(bundle);
    });
    const nextFingerprint = fingerprintOf(normalized);
    const changed = nextFingerprint !== CURRENT_FINGERPRINT;
    CURRENT = normalized;
    CURRENT_FINGERPRINT = nextFingerprint;
    CURRENT_REVISION = hash32(nextFingerprint).toString(36);
    INDEX = null;
    return changed;
  }

  function parseStoredBundles(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const output = {};
    Object.keys(value).forEach((id) => {
      const bundle = value[id];
      if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) return;
      output[id] = bundle;
    });
    return output;
  }

  function readStoredBundles() {
    return new Promise((resolve) => {
      const storage = globalThis.chrome && globalThis.chrome.storage && globalThis.chrome.storage.local;
      if (!storage || typeof storage.get !== "function") {
        resolve({});
        return;
      }
      try {
        storage.get([STORAGE_KEY], (data) => {
          void (globalThis.chrome.runtime && globalThis.chrome.runtime.lastError);
          resolve(parseStoredBundles(data && data[STORAGE_KEY]));
        });
      } catch (_error) {
        resolve({});
      }
    });
  }

  async function loadConfigured(settings, providedBundles) {
    const settingsObject = settings && typeof settings === "object" ? settings : {};
    const bundles = providedBundles && typeof providedBundles === "object"
      ? parseStoredBundles(providedBundles)
      : await readStoredBundles();
    const active = [];
    if (settingsObject.learn && settingsObject.learn.glossary === true) {
      const targetLanguage = safeTargetLanguage(settingsObject.targetLanguage);
      const metadata = Array.isArray(settingsObject.glossaries) ? settingsObject.glossaries : [];
      metadata.forEach((item) => {
        if (!item || typeof item !== "object" || typeof item.id !== "string" || item.enabled === false) return;
        const raw = bundles[item.id];
        if (!raw) return;
        let bundle;
        try {
          bundle = validateBundle(raw);
        } catch (_error) {
          return;
        }
        if (bundle.targetLanguage !== targetLanguage) return;
        active.push({ ...bundle, id: item.id });
      });
    }
    return configure(active);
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

  function createBucket() {
    return {
      ALL: [],
      BY_NAME: new Map(),
      INLINE_BY_NAME: new Map(),
      INLINE: [],
      TOKEN_BY_ZH: new Map(),
      INLINE_TRIE_ROOT: { children: new Map(), entry: null },
      INLINE_START_CODES: new Uint8Array(0x10000),
      INLINE_START_ASTRAL: new Set(),
    };
  }

  function buildBucket(bucket, usedTokens, enByToken) {
    bucket.INLINE = Array.from(bucket.INLINE_BY_NAME.keys()).sort(
      (a, b) => Array.from(b).length - Array.from(a).length || a.localeCompare(b, "zh")
    );
    bucket.INLINE.forEach((zh) => {
      const en = bucket.INLINE_BY_NAME.get(zh);
      let salt = 0;
      let token = "";
      do {
        token = `BTG${encodeToken(hash32(`${zh}\u0000${en}\u0000${salt}`))}`;
        salt += 1;
      } while (usedTokens.has(token) && enByToken.get(token) !== en);
      usedTokens.add(token);
      enByToken.set(token, en);
      bucket.TOKEN_BY_ZH.set(zh, token);
      let node = bucket.INLINE_TRIE_ROOT;
      for (const char of zh) {
        const codePoint = char.codePointAt(0);
        let child = node.children.get(codePoint);
        if (!child) {
          child = { children: new Map(), entry: null };
          node.children.set(codePoint, child);
        }
        node = child;
      }
      node.entry = { en, token };
      const codePoint = zh.codePointAt(0);
      if (codePoint < 0x10000) bucket.INLINE_START_CODES[codePoint] = 1;
      else bucket.INLINE_START_ASTRAL.add(codePoint);
    });
  }

  function ensureIndex() {
    if (INDEX) return INDEX;
    const ALL = [];
    const BY_LANGUAGE = new Map();
    const EN_BY_TOKEN = new Map();
    const usedTokens = new Set();
    CURRENT.forEach((bundle) => {
      const targetLanguage = bundle.targetLanguage;
      let bucket = BY_LANGUAGE.get(targetLanguage);
      if (!bucket) {
        bucket = createBucket();
        BY_LANGUAGE.set(targetLanguage, bucket);
      }
      bundle.entries.forEach((entry) => {
        const row = [entry.source, entry.target, entry.confidence, entry.group || "", bundle.id];
        ALL.push(row);
        bucket.ALL.push(row);
        if (bucket.BY_NAME.has(entry.source)) return;
        bucket.BY_NAME.set(entry.source, {
          en: entry.target,
          confidence: entry.confidence,
          glossaryId: bundle.id,
          group: entry.group || "",
        });
        if (entry.confidence >= INLINE_CONFIDENCE) {
          bucket.INLINE_BY_NAME.set(entry.source, entry.target);
        }
      });
    });
    BY_LANGUAGE.forEach((bucket) => buildBucket(bucket, usedTokens, EN_BY_TOKEN));
    INDEX = { ALL, BY_LANGUAGE, EN_BY_TOKEN };
    return INDEX;
  }

  function bucketFor(targetLanguage) {
    const index = ensureIndex();
    return index.BY_LANGUAGE.get(safeTargetLanguage(targetLanguage)) || null;
  }

  function exact(text, targetLanguage = "en") {
    const key = normalizeKey(text);
    if (!key) return null;
    const bucket = bucketFor(targetLanguage);
    if (!bucket) return null;
    const hit = bucket.BY_NAME.get(key);
    return hit ? hit.en : null;
  }

  function exactEnvelope(text, targetLanguage = "en") {
    const source = normalizeNfc(String(text || ""));
    if (!source || source.includes("\n") || source.includes("\r")) return null;
    const bucket = bucketFor(targetLanguage);
    if (!bucket) return null;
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
    const hit = bucket.BY_NAME.get(working);
    if (!hit) return null;
    return `${open}${hit.en}${inner}${close}${outer}`;
  }

  function confidence(text, targetLanguage = "en") {
    const bucket = bucketFor(targetLanguage);
    if (!bucket) return 0;
    const hit = bucket.BY_NAME.get(normalizeKey(text));
    return hit ? hit.confidence : 0;
  }

  function isInline(text, targetLanguage = "en") {
    const bucket = bucketFor(targetLanguage);
    if (!bucket) return false;
    const hit = bucket.BY_NAME.get(normalizeKey(text));
    return !!(hit && hit.confidence >= INLINE_CONFIDENCE);
  }

  function replaceInline(text, targetLanguage, render) {
    const bucket = bucketFor(targetLanguage);
    const source = normalizeNfc(String(text || ""));
    if (!bucket || !bucket.INLINE.length) return { text: source, applied: false };
    let out = source;
    if (!out) return { text: out, applied: false };
    const { INLINE_TRIE_ROOT, INLINE_START_CODES, INLINE_START_ASTRAL } = bucket;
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

  ROOT.Glossary = {
    SCHEMA,
    SCHEMA_VERSION,
    STORAGE_KEY,
    SUPPORTED_TARGET_LANGUAGES,
    MAX_GLOSSARIES,
    MAX_ENTRIES_PER_GLOSSARY,
    MAX_TOTAL_ENTRIES,
    inlineConfidence: INLINE_CONFIDENCE,
    validateBundle,
    configure,
    loadConfigured,
    readStoredBundles,
    normalizeTargetLanguage,
    matchesTargetLanguage(glossaryTarget, activeTarget) {
      return normalizeTargetLanguage(glossaryTarget) === normalizeTargetLanguage(activeTarget);
    },
    get glossaries() {
      return CURRENT.slice();
    },
    get entries() {
      return ensureIndex().ALL;
    },
    get indexed() {
      return INDEX !== null;
    },
    get revision() {
      return CURRENT_REVISION;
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
  };
})();
