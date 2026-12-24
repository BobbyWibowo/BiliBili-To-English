(function () {
  // Content scripts share window.BTE (Firefox's globalThis there is a sandbox); workers have no window.
  const HOST = typeof window !== "undefined" ? window : globalThis;
  const ROOT = (HOST.BTE = HOST.BTE || {});

  // One compacted base plus one small log per page, so tabs never overwrite each other.
  const BASE_KEY = "bteCacheV3";
  const LOG_PREFIX = "bteCacheV3:log:";
  const LEGACY_KEY = "btePersistentCacheV2";
  const CACHE_VERSION = "v1";
  const ENGINE_CACHE_VERSIONS = Object.freeze({
    google: 2,
    microsoft: 2,
    baidu: 2,
  });
  const NEGATIVE = "__BTE_NO_TRANSLATION__";
  const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
  const DEFAULT_MAX_ENTRIES = 80000;
  const HIT_WEIGHT_MS = 30 * 60 * 1000;

  function local() {
    try {
      const api = globalThis.chrome;
      return api && api.storage && api.storage.local ? api.storage.local : null;
    } catch (_error) {
      return null;
    }
  }

  // After an extension update, old pages' storage calls throw; they just do nothing then.
  function call(method, arg) {
    const area = local();
    return new Promise((resolve) => {
      try {
        if (!area) resolve(undefined);
        else area[method](arg, resolve);
      } catch (_error) {
        resolve(undefined);
      }
    });
  }

  async function getAll() {
    return (await call("get", null)) || null;
  }

  function isCacheKey(key) {
    return key === BASE_KEY || key === LEGACY_KEY || key === "bteNamesV1" || String(key).startsWith(LOG_PREFIX);
  }

  function engineCacheVersion(engine) {
    const version = Number(ENGINE_CACHE_VERSIONS[String(engine || "")]);
    return Number.isInteger(version) && version > 1 ? version : 1;
  }

  function engineCacheToken(engine) {
    const name = String(engine || "");
    const version = engineCacheVersion(name);
    return version > 1 ? `${name}@${version}` : name;
  }

  function parseEngineToken(token) {
    const raw = String(token || "");
    const match = /^(.*)@(\d+)$/.exec(raw);
    if (!match) return { engine: raw, version: 1 };
    const version = Number(match[2]);
    if (!Number.isInteger(version) || version < 1) return { engine: raw, version: 1 };
    return { engine: match[1], version };
  }

  function cacheKey(engine, sourceLanguage, targetLanguage, text) {
    return `${CACHE_VERSION}::${engineCacheToken(engine)}::${sourceLanguage || "auto"}::${targetLanguage}::${text}`;
  }

  function parseCacheKey(key) {
    const parts = String(key).split("::");
    if (parts.length < 5 || parts[0] !== CACHE_VERSION) return null;
    const engineInfo = parseEngineToken(parts[1]);
    return {
      engine: engineInfo.engine,
      engineVersion: engineInfo.version,
      sourceLanguage: parts[2],
      targetLanguage: parts[3],
      text: parts.slice(4).join("::"),
    };
  }

  function isCurrentCacheKey(key) {
    const value = String(key);
    if (!value.startsWith(`${CACHE_VERSION}::`)) return false;
    const parts = value.split("::");
    if (parts.length < 5) return false;
    const engineInfo = parseEngineToken(parts[1]);
    return engineInfo.version === engineCacheVersion(engineInfo.engine);
  }

  // Exact UTF-8 byte length of JSON.stringify(text), including surrounding quotes.
  function jsonStringBytes(text) {
    let bytes = 2;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (
        code === 0x22 ||
        code === 0x5c ||
        code === 0x08 ||
        code === 0x0c ||
        code === 0x0a ||
        code === 0x0d ||
        code === 0x09
      ) {
        bytes += 2;
      } else if (code < 0x20) {
        bytes += 6;
      } else if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i += 1;
        } else {
          bytes += 6;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        bytes += 6;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  function entryBytes(key, value, entry) {
    const updatedAt = (entry && entry.updatedAt) || 0;
    const expiresAt = (entry && entry.expiresAt) || 0;
    const hits = (entry && entry.hits) || 0;
    return (
      jsonStringBytes(String(key)) +
      jsonStringBytes(value == null ? "" : String(value)) +
      String(updatedAt).length +
      String(expiresAt).length +
      String(hits).length +
      7
    );
  }

  function entrySize(key, entry) {
    const bytes = entryBytes(key, entry.value, entry);
    entry.bytes = bytes;
    return bytes;
  }

  const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

  function textBytes(text) {
    if (encoder) return encoder.encode(text).length;
    let bytes = 0;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i += 1;
        } else {
          bytes += 3;
        }
      } else bytes += 3;
    }
    return bytes;
  }

  function parseRows(text) {
    try {
      const rows = JSON.parse(text);
      return Array.isArray(rows) ? rows : null;
    } catch (_error) {
      return null;
    }
  }

  function mergeValues(prior, entry) {
    const newer = (entry.updatedAt || 0) >= (prior.updatedAt || 0) ? entry : prior;
    const hits = Math.max(entry.hits || 0, prior.hits || 0);
    if (newer.hits !== hits) {
      newer.hits = hits;
      newer.bytes = 0;
    }
    return newer;
  }

  function encodeRows(entries, hitEntries) {
    const rows = [];
    entries.forEach((entry, key) => {
      if (entry && entry.value != null) rows.push([key, entry.value, entry.updatedAt || 0, entry.expiresAt || 0, entry.hits || 0]);
    });
    if (hitEntries && typeof hitEntries.forEach === "function") {
      hitEntries.forEach((entry, key) => {
        if (!entry || entries.has(key)) return;
        rows.push([key, entry.updatedAt || 0, entry.hits || 0]);
      });
    }
    return JSON.stringify(rows);
  }

  function encodeHitRows(entries) {
    const rows = [];
    entries.forEach((entry, key) => {
      if (entry) rows.push([key, entry.updatedAt || 0, entry.hits || 0]);
    });
    return JSON.stringify(rows);
  }

  function decodeAll(data) {
    const now = Date.now();
    const entries = new Map();
    const hitRows = new Map();
    const logKeys = [];
    let logChars = 0;
    let legacy = false;
    let totalBytes = 0;
    let negativeBytes = 0;
    let statsCount = 0;
    let needsRecompute = false;

    const mergeComputed = (key, entry) => {
      const existing = entries.get(key);
      if (!existing) {
        entrySize(key, entry);
        entries.set(key, entry);
        totalBytes += entry.bytes;
        if (entry.value === NEGATIVE) negativeBytes += entry.bytes;
        else statsCount += 1;
        return;
      }
      const oldBytes = Number.isFinite(existing.bytes) && existing.bytes > 0
        ? existing.bytes
        : entrySize(key, existing);
      totalBytes -= oldBytes;
      if (existing.value === NEGATIVE) negativeBytes -= oldBytes;
      else statsCount -= 1;
      const merged = mergeValues(existing, entry);
      if (!Number.isFinite(merged.bytes) || merged.bytes <= 0) entrySize(key, merged);
      entries.set(key, merged);
      totalBytes += merged.bytes;
      if (merged.value === NEGATIVE) negativeBytes += merged.bytes;
      else statsCount += 1;
    };

    const old = data[LEGACY_KEY];
    if (old && typeof old === "object" && old.entries && typeof old.entries === "object") {
      legacy = true;
      Object.keys(old.entries).forEach((key) => {
        const entry = old.entries[key];
        if (!entry || entry.value == null || (entry.expiresAt && entry.expiresAt <= now)) return;
        mergeComputed(key, {
          value: entry.value,
          updatedAt: entry.updatedAt || 0,
          expiresAt: entry.expiresAt || 0,
          hits: entry.hits || 0,
        });
      });
    } else if (old !== undefined) {
      legacy = true;
    }

    if (typeof data[BASE_KEY] === "string") {
      const rows = parseRows(data[BASE_KEY]);
      if (rows) {
        totalBytes += rows.length ? Math.max(0, textBytes(data[BASE_KEY]) - 1) : 0;
        const seen = new Set();
        rows.forEach((row) => {
          if (!Array.isArray(row) || row[0] == null || row[1] == null) {
            needsRecompute = true;
            return;
          }
          const key = row[0];
          const entry = {
            value: row[1],
            updatedAt: row[2] || 0,
            expiresAt: row[3] || 0,
            hits: row[4] || 0,
          };
          if (entry.expiresAt && entry.expiresAt <= now) {
            totalBytes -= entryBytes(key, entry.value, entry);
            return;
          }
          if (seen.has(key) || entries.has(key)) {
            needsRecompute = true;
            const existing = entries.get(key);
            entries.set(key, mergeValues(existing, entry));
            return;
          }
          seen.add(key);
          entries.set(key, entry);
          if (entry.value === NEGATIVE) negativeBytes += entryBytes(key, entry.value, entry);
          else statsCount += 1;
        });
      } else {
        needsRecompute = true;
      }
    }

    Object.keys(data).forEach((key) => {
      if (!key.startsWith(LOG_PREFIX)) return;
      logKeys.push(key);
      if (typeof data[key] !== "string") return;
      logChars += data[key].length;
      const rows = parseRows(data[key]);
      if (!rows) return;
      rows.forEach((row) => {
        if (!Array.isArray(row) || row[0] == null) return;
        const rowKey = row[0];
        if (row.length === 3) {
          const hit = { updatedAt: row[1] || 0, hits: row[2] || 0 };
          const prior = hitRows.get(rowKey);
          if (!prior) hitRows.set(rowKey, hit);
          else {
            prior.updatedAt = Math.max(prior.updatedAt, hit.updatedAt);
            prior.hits = Math.max(prior.hits, hit.hits);
          }
          return;
        }
        if (row[1] == null) return;
        const entry = {
          value: row[1],
          updatedAt: row[2] || 0,
          expiresAt: row[3] || 0,
          hits: row[4] || 0,
        };
        if (entry.expiresAt && entry.expiresAt <= now) return;
        mergeComputed(rowKey, entry);
      });
    });

    hitRows.forEach((hit, key) => {
      const entry = entries.get(key);
      if (!entry) return;
      const oldBytes = Number.isFinite(entry.bytes) && entry.bytes > 0
        ? entry.bytes
        : entrySize(key, entry);
      let changed = false;
      if (hit.updatedAt > (entry.updatedAt || 0)) {
        entry.updatedAt = hit.updatedAt;
        changed = true;
      }
      if (hit.hits > (entry.hits || 0)) {
        entry.hits = hit.hits;
        changed = true;
      }
      if (changed) {
        const newBytes = entrySize(key, entry);
        totalBytes += newBytes - oldBytes;
        if (entry.value === NEGATIVE) negativeBytes += newBytes - oldBytes;
      }
    });

    if (needsRecompute) {
      totalBytes = 0;
      negativeBytes = 0;
      statsCount = 0;
      entries.forEach((entry, key) => {
        const bytes = Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : entrySize(key, entry);
        totalBytes += bytes;
        if (entry.value === NEGATIVE) negativeBytes += bytes;
        else statsCount += 1;
      });
    }

    return {
      entries,
      logKeys,
      legacy,
      logChars,
      bytes: totalBytes,
      statsCount,
      statsBytes: totalBytes - negativeBytes,
    };
  }

  async function readAll() {
    return decodeAll((await getAll()) || {});
  }

  function prune(entries, maxBytes, maxEntries, removed, knownBytes, removedDetails) {
    const now = Date.now();
    const trusted = Number.isFinite(knownBytes) && knownBytes >= 0;
    let total = trusted ? knownBytes : 0;
    const noteRemoved = (key, entry, bytes) => {
      if (removed && typeof removed.push === "function") removed.push(key);
      if (removedDetails && typeof removedDetails.push === "function") {
        removedDetails.push({ key, bytes, negative: !!entry && entry.value === NEGATIVE });
      }
    };
    const bytesOf = (key, entry) => {
      return Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : entrySize(key, entry);
    };
    entries.forEach((entry, key) => {
      if (!entry || (entry.expiresAt && entry.expiresAt <= now)) {
        const bytes = entry ? bytesOf(key, entry) : 0;
        if (trusted) total -= bytes;
        entries.delete(key);
        noteRemoved(key, entry, bytes);
        return;
      }
      if (!trusted) total += bytesOf(key, entry);
    });
    const byteBudget =
      Number.isFinite(maxBytes) && maxBytes > 64 * 1024 ? maxBytes : DEFAULT_MAX_BYTES;
    const entryBudget =
      Number.isFinite(maxEntries) && maxEntries >= 100
        ? Math.floor(maxEntries)
        : DEFAULT_MAX_ENTRIES;
    const overBytes = total > byteBudget;
    const overEntries = entries.size > entryBudget;
    if (!overBytes && !overEntries) return total;
    const score = (entry) => (entry.updatedAt || 0) + (entry.hits || 0) * HIT_WEIGHT_MS;
    const sorted = Array.from(entries.entries()).sort((a, b) => score(a[1]) - score(b[1]));
    const targetBytes = byteBudget * 0.8;
    const targetEntries = Math.floor(entryBudget * 0.8);
    for (const [key, entry] of sorted) {
      const bytesDone = !overBytes || total <= targetBytes;
      const entriesDone = !overEntries || entries.size <= targetEntries;
      if (bytesDone && entriesDone) break;
      if (entries.size <= 1 && total <= byteBudget && entries.size <= entryBudget) break;
      const bytes = bytesOf(key, entry);
      total -= bytes;
      entries.delete(key);
      noteRemoved(key, entry, bytes);
    }
    return total;
  }

  async function compact(maxBytes, maxEntries) {
    const data = await getAll();
    if (!data) return;
    const { entries, logKeys, legacy } = decodeAll(data);
    prune(entries, maxBytes, maxEntries);
    const stale = logKeys.concat(legacy ? [LEGACY_KEY] : []);
    await writeSnapshot(entries, stale);
  }

  async function writeSnapshot(entries, staleKeys) {
    let stale;
    if (Array.isArray(staleKeys)) {
      stale = staleKeys.filter((key) => key === LEGACY_KEY || String(key).startsWith(LOG_PREFIX));
    } else {
      const data = (await getAll()) || {};
      stale = Object.keys(data).filter(
        (key) => key === LEGACY_KEY || String(key).startsWith(LOG_PREFIX)
      );
    }
    await call("set", { [BASE_KEY]: encodeRows(entries) });
    if (stale.length) await call("remove", stale);
  }

  async function removeAll() {
    const keys = Object.keys((await getAll()) || {}).filter(isCacheKey);
    if (keys.length) await call("remove", keys);
  }

  function stats(entries) {
    let count = 0;
    let bytes = 0;
    entries.forEach((entry, key) => {
      if (!entry || entry.value === NEGATIVE) return;
      count += 1;
      bytes += Number.isFinite(entry.bytes) && entry.bytes > 0 ? entry.bytes : entrySize(key, entry);
    });
    return { count, bytes };
  }

  ROOT.CacheStore = {
    BASE_KEY,
    LOG_PREFIX,
    LEGACY_KEY,
    CACHE_VERSION,
    ENGINE_CACHE_VERSIONS,
    DEFAULT_MAX_BYTES,
    DEFAULT_MAX_ENTRIES,
    isCacheKey,
    engineCacheVersion,
    cacheKey,
    parseCacheKey,
    isCurrentCacheKey,
    entryBytes,
    entrySize,
    encodeRows,
    encodeHitRows,
    decodeAll,
    readAll,
    prune,
    compact,
    writeSnapshot,
    removeAll,
    stats,
  };
})();
