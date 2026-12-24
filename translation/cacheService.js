(function () {
  const HOST = typeof window !== "undefined" ? window : globalThis;
  const ROOT = (HOST.BTE = HOST.BTE || {});
  const SETTINGS_KEY = "bteSettingsV2";
  const NEGATIVE = "__BTE_NO_TRANSLATION__";
  const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
  const DEFAULT_MAX_ENTRIES = 80000;
  const DEFAULT_TTL_MS = 365 * 24 * 60 * 60 * 1000;
  const PERSIST_DEBOUNCE_MS = 500;
  const HIT_PERSIST_DEBOUNCE_MS = 30000;
  const LOG_ROLL_CHARS = 512 * 1024;
  const MAX_LOG_KEYS = 32;

  function localArea() {
    try {
      const api = globalThis.chrome;
      return api && api.storage && api.storage.local ? api.storage.local : null;
    } catch (_error) {
      return null;
    }
  }

  function localCall(method, arg) {
    const area = localArea();
    return new Promise((resolve) => {
      try {
        if (!area) resolve(undefined);
        else area[method](arg, resolve);
      } catch (_error) {
        resolve(undefined);
      }
    });
  }

  function syncGet(key) {
    return new Promise((resolve) => {
      try {
        const area = globalThis.chrome && globalThis.chrome.storage && globalThis.chrome.storage.sync;
        if (!area) {
          resolve(null);
          return;
        }
        area.get([key], (data) => resolve(data || null));
      } catch (_error) {
        resolve(null);
      }
    });
  }

  function normalizeLimits(cache) {
    const source = cache && typeof cache === "object" ? cache : {};
    return {
      maxBytes:
        Number.isFinite(source.maxBytes) && source.maxBytes > 64 * 1024
          ? Math.floor(source.maxBytes)
          : DEFAULT_MAX_BYTES,
      maxEntries:
        Number.isFinite(source.maxEntries) && source.maxEntries >= 100
          ? Math.floor(source.maxEntries)
          : DEFAULT_MAX_ENTRIES,
      ttlMs:
        Number.isFinite(source.ttlMs) && source.ttlMs > 10_000
          ? Math.floor(source.ttlMs)
          : DEFAULT_TTL_MS,
    };
  }

  class CacheService {
    constructor() {
      this.entries = new Map();
      this.pendingLog = new Map();
      this.pendingHits = new Map();
      this.dirtyHits = new Set();
      this.bytes = 0;
      this.statsCount = 0;
      this.statsBytes = 0;
      this.logKeys = new Set();
      this.logCount = 0;
      this.logChars = 0;
      this.legacyKeyPresent = false;
      this.maxBytes = DEFAULT_MAX_BYTES;
      this.maxEntries = DEFAULT_MAX_ENTRIES;
      this.defaultTtlMs = DEFAULT_TTL_MS;
      this.session = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      this.seq = 0;
      this.dirty = false;
      this.needsCompaction = false;
      this.loaded = false;
      this.loadPromise = null;
      this.flushPromise = null;
      this.flushPending = false;
      this.persistTimer = null;
      this.hitPersistTimer = null;
    }

    ensureLoaded() {
      if (!this.loadPromise) this.loadPromise = this.load();
      return this.loadPromise;
    }

    async refreshSettings() {
      const data = await syncGet(SETTINGS_KEY);
      const settings = data && data[SETTINGS_KEY];
      this.setCacheSettings(settings && settings.cache);
    }

    setCacheSettings(cache) {
      const limits = normalizeLimits(cache);
      const changed =
        limits.maxBytes !== this.maxBytes ||
        limits.maxEntries !== this.maxEntries ||
        limits.ttlMs !== this.defaultTtlMs;
      this.maxBytes = limits.maxBytes;
      this.maxEntries = limits.maxEntries;
      this.defaultTtlMs = limits.ttlMs;
      if (!changed || !this.loaded) return;
      const removed = this.pruneEntries();
      if (removed.length) void this.flush();
    }

    entrySize(key, entry) {
      const store = ROOT.CacheStore;
      if (store && typeof store.entrySize === "function") return store.entrySize(key, entry);
      const bytes = store && typeof store.entryBytes === "function"
        ? store.entryBytes(key, entry.value, entry)
        : (String(key).length + String(entry.value || "").length) * 2 + 48;
      entry.bytes = bytes;
      return bytes;
    }

    entrySizeCached(key, entry) {
      if (Number.isFinite(entry.bytes) && entry.bytes > 0) return entry.bytes;
      return this.entrySize(key, entry);
    }

    isCountedEntry(entry) {
      return !!entry && entry.value != null && entry.value !== NEGATIVE;
    }

    recomputeAccounting() {
      let total = 0;
      let count = 0;
      let statsBytes = 0;
      this.entries.forEach((entry, key) => {
        if (!entry) return;
        const bytes = this.entrySizeCached(key, entry);
        total += bytes;
        if (this.isCountedEntry(entry)) {
          count += 1;
          statsBytes += bytes;
        }
      });
      this.bytes = total;
      this.statsCount = count;
      this.statsBytes = statsBytes;
    }

    removeEntry(key) {
      const entry = this.entries.get(key);
      if (!entry) return false;
      const bytes = this.entrySizeCached(key, entry);
      const counted = this.isCountedEntry(entry);
      this.entries.delete(key);
      this.bytes -= bytes;
      if (counted) {
        this.statsCount -= 1;
        this.statsBytes -= bytes;
      }
      this.pendingLog.delete(key);
      this.dirtyHits.delete(key);
      if (this.pendingHits) this.pendingHits.delete(key);
      return true;
    }

    overBudget() {
      return this.bytes > this.maxBytes || this.entries.size > this.maxEntries;
    }

    async load() {
      await this.refreshSettings();
      const store = ROOT.CacheStore;
      if (!store) {
        this.loaded = true;
        return;
      }
      const { entries, logKeys, legacy, logChars, bytes, statsCount, statsBytes } = await store.readAll();
      const removed = [];
      if (typeof store.isCurrentCacheKey === "function") {
        for (const key of Array.from(entries.keys())) {
          if (store.isCurrentCacheKey(key)) continue;
          entries.delete(key);
          removed.push(key);
        }
      }
      this.entries = entries;
      this.logKeys = new Set(logKeys);
      this.logCount = this.logKeys.size;
      this.logChars = logChars || 0;
      this.legacyKeyPresent = legacy;
      if (Number.isFinite(bytes) && Number.isFinite(statsCount) && Number.isFinite(statsBytes)) {
        this.bytes = bytes;
        this.statsCount = statsCount;
        this.statsBytes = statsBytes;
      } else {
        this.recomputeAccounting();
      }
      if (removed.length) this.recomputeAccounting();
      if (this.overBudget()) {
        const pruned = this.pruneEntries();
        for (const key of pruned) removed.push(key);
      }
      this.needsCompaction =
        legacy ||
        this.logKeys.size >= MAX_LOG_KEYS ||
        this.logChars > LOG_ROLL_CHARS ||
        removed.length > 0;
      this.dirty = this.needsCompaction;
      this.loaded = true;
      if (this.dirty) await this.flush();
    }

    pruneEntries() {
      const store = ROOT.CacheStore;
      if (!store) return [];
      const removed = [];
      const details = [];
      this.bytes = store.prune(this.entries, this.maxBytes, this.maxEntries, removed, this.bytes, details);
      if (removed.length) {
        for (const detail of details) {
          if (!detail.negative) {
            this.statsCount -= 1;
            this.statsBytes -= detail.bytes;
          }
        }
        for (const key of removed) {
          this.pendingLog.delete(key);
          this.dirtyHits.delete(key);
          this.pendingHits.delete(key);
        }
        this.needsCompaction = true;
        this.dirty = true;
      }
      return removed;
    }

    clearHitTimer() {
      if (!this.hitPersistTimer) return;
      clearTimeout(this.hitPersistTimer);
      this.hitPersistTimer = null;
    }

    scheduleHitPersist() {
      if (this.hitPersistTimer) return;
      this.hitPersistTimer = setTimeout(() => {
        this.hitPersistTimer = null;
        if (!this.dirtyHits.size) return;
        this.dirty = true;
        void this.flush();
      }, HIT_PERSIST_DEBOUNCE_MS);
    }

    schedulePersist(delay) {
      if (this.persistTimer) return;
      this.persistTimer = setTimeout(() => {
        this.persistTimer = null;
        void this.flush();
      }, Number.isFinite(delay) ? delay : PERSIST_DEBOUNCE_MS);
    }

    flush() {
      if (!this.loaded) return Promise.resolve();
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      if (this.flushPromise) {
        this.flushPending = true;
        return this.flushPromise;
      }
      this.flushPromise = (async () => {
        do {
          this.flushPending = false;
          await this.flushOnce();
        } while (this.flushPending || this.dirty);
      })()
        .catch(() => {})
        .finally(() => {
          this.flushPromise = null;
        });
      return this.flushPromise;
    }

    async flushOnce() {
      const store = ROOT.CacheStore;
      if (!store) {
        this.dirty = false;
        return;
      }
      if (this.needsCompaction || this.logKeys.size >= MAX_LOG_KEYS || this.logChars > LOG_ROLL_CHARS) {
        const removed = [];
        const details = [];
        this.bytes = store.prune(this.entries, this.maxBytes, this.maxEntries, removed, this.bytes, details);
        if (removed.length) {
          for (const detail of details) {
            if (!detail.negative) {
              this.statsCount -= 1;
              this.statsBytes -= detail.bytes;
            }
          }
          for (const key of removed) {
            this.pendingLog.delete(key);
            this.dirtyHits.delete(key);
            this.pendingHits.delete(key);
          }
        }
        const stale = Array.from(this.logKeys);
        if (this.legacyKeyPresent) stale.push(store.LEGACY_KEY);
        this.logKeys.clear();
        this.logCount = 0;
        this.logChars = 0;
        this.legacyKeyPresent = false;
        this.pendingLog.clear();
        this.dirtyHits.clear();
        this.pendingHits.clear();
        this.clearHitTimer();
        this.needsCompaction = false;
        await store.writeSnapshot(this.entries, stale);
        this.dirty = this.pendingLog.size > 0 || this.dirtyHits.size > 0 || this.needsCompaction;
        return;
      }
      if (this.dirtyHits.size) {
        const now = Date.now();
        for (const key of this.dirtyHits) {
          const entry = this.entries.get(key);
          if (!entry || entry.value == null || (entry.expiresAt && entry.expiresAt <= now)) continue;
          this.pendingHits.set(key, { updatedAt: entry.updatedAt || 0, hits: entry.hits || 0 });
        }
        this.dirtyHits.clear();
        this.clearHitTimer();
      }
      if (!this.pendingLog.size && !this.pendingHits.size) {
        this.dirty = this.needsCompaction;
        return;
      }
      const text = store.encodeRows(this.pendingLog, this.pendingHits);
      this.pendingLog.clear();
      this.pendingHits.clear();
      const key = `${store.LOG_PREFIX}${this.session}-${this.seq++}`;
      await localCall("set", { [key]: text });
      this.logKeys.add(key);
      this.logCount = this.logKeys.size;
      this.logChars += text.length;
      if (
        text.length > LOG_ROLL_CHARS ||
        this.logKeys.size >= MAX_LOG_KEYS ||
        this.logChars > LOG_ROLL_CHARS
      ) {
        this.needsCompaction = true;
      }
      this.dirty = this.pendingLog.size > 0 || this.dirtyHits.size > 0 || this.needsCompaction;
    }

    async get(keys) {
      await this.ensureLoaded();
      const now = Date.now();
      const out = {};
      let expired = false;
      const list = Array.isArray(keys) ? keys : [];
      for (const key of list) {
        if (typeof key !== "string" || !key) continue;
        const entry = this.entries.get(key);
        if (!entry || entry.value == null || (entry.expiresAt && entry.expiresAt <= now)) {
          if (entry) {
            this.removeEntry(key);
            expired = true;
          }
          continue;
        }
        const oldBytes = this.entrySizeCached(key, entry);
        const oldUpdatedAt = entry.updatedAt || 0;
        const oldHits = entry.hits || 0;
        entry.updatedAt = now;
        entry.hits = oldHits + 1;
        const delta =
          (String(now).length - String(oldUpdatedAt).length) +
          (String(entry.hits).length - String(oldHits).length);
        entry.bytes = oldBytes + delta;
        this.bytes += delta;
        if (this.isCountedEntry(entry)) this.statsBytes += delta;
        this.dirtyHits.add(key);
        out[key] = {
          value: entry.value,
          updatedAt: entry.updatedAt,
          expiresAt: entry.expiresAt || 0,
          hits: entry.hits,
        };
      }
      if (expired) {
        this.needsCompaction = true;
        this.dirty = true;
        this.schedulePersist();
      } else if (this.dirtyHits.size) {
        this.scheduleHitPersist();
      }
      return { ok: true, entries: out };
    }

    async put(list) {
      await this.ensureLoaded();
      const now = Date.now();
      let changed = false;
      for (const item of Array.isArray(list) ? list : []) {
        if (!item || typeof item.key !== "string" || !item.key || item.value == null) continue;
        const ttlMs =
          Number.isFinite(item.ttlMs) && item.ttlMs > 0 ? Math.floor(item.ttlMs) : this.defaultTtlMs;
        const existing = this.entries.get(item.key);
        const oldBytes = existing ? this.entrySizeCached(item.key, existing) : 0;
        if (existing && this.isCountedEntry(existing)) {
          this.statsCount -= 1;
          this.statsBytes -= oldBytes;
        }
        const entry = {
          value: item.value,
          updatedAt: now,
          expiresAt: now + ttlMs,
          hits: (existing && existing.hits) || 0,
        };
        const newBytes = this.entrySize(item.key, entry);
        this.bytes += newBytes - oldBytes;
        if (this.isCountedEntry(entry)) {
          this.statsCount += 1;
          this.statsBytes += newBytes;
        }
        this.entries.set(item.key, entry);
        this.pendingLog.set(item.key, entry);
        this.dirtyHits.delete(item.key);
        if (this.pendingHits) this.pendingHits.delete(item.key);
        changed = true;
      }
      if (!changed) return { ok: true };
      this.dirty = true;
      if (this.overBudget()) this.pruneEntries();
      this.schedulePersist();
      return { ok: true };
    }

    async dropLanguages(targetLanguage) {
      await this.ensureLoaded();
      const target = String(targetLanguage || "");
      if (!target) return { ok: false };
      let removed = 0;
      const store = ROOT.CacheStore;
      for (const key of Array.from(this.entries.keys())) {
        const parsed =
          store && typeof store.parseCacheKey === "function" ? store.parseCacheKey(key) : null;
        if (parsed && parsed.targetLanguage === target) continue;
        this.removeEntry(key);
        removed += 1;
      }
      if (removed) {
        this.needsCompaction = true;
        this.dirty = true;
        await this.flush();
      }
      return { ok: true, removed };
    }

    async compact() {
      await this.ensureLoaded();
      const removed = this.pruneEntries();
      this.needsCompaction = true;
      this.dirty = true;
      await this.flush();
      return { ok: true, removed: removed.length };
    }

    async clear() {
      await this.ensureLoaded();
      if (this.flushPromise) await this.flushPromise;
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      this.clearHitTimer();
      this.entries.clear();
      this.pendingLog.clear();
      this.pendingHits.clear();
      this.dirtyHits.clear();
      this.bytes = 0;
      this.statsCount = 0;
      this.statsBytes = 0;
      this.logKeys.clear();
      this.logCount = 0;
      this.logChars = 0;
      this.legacyKeyPresent = false;
      this.dirty = false;
      this.needsCompaction = false;
      if (ROOT.CacheStore) await ROOT.CacheStore.removeAll();
      return { ok: true };
    }

    async stats() {
      await this.ensureLoaded();
      return {
        ok: true,
        count: this.statsCount,
        bytes: this.statsBytes,
        maxEntries: this.maxEntries,
        maxBytes: this.maxBytes,
      };
    }
  }

  ROOT.CacheService = CacheService;
})();
