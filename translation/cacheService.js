(function () {
  const HOST = typeof window !== "undefined" ? window : globalThis;
  const ROOT = (HOST.BTE = HOST.BTE || {});
  const SETTINGS_KEY = "bteSettingsV2";
  const NEGATIVE = "__BTE_NO_TRANSLATION__";
  const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
  const DEFAULT_MAX_ENTRIES = 10000;
  const DEFAULT_TTL_MS = 365 * 24 * 60 * 60 * 1000;
  const PERSIST_DEBOUNCE_MS = 500;
  const HIT_PERSIST_DEBOUNCE_MS = 30000;
  const LOG_ROLL_CHARS = 256 * 1024;
  const MAX_LOG_KEYS = 8;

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
      this.dirtyHits = new Set();
      this.bytes = 0;
      this.logCount = 0;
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

    async load() {
      await this.refreshSettings();
      const store = ROOT.CacheStore;
      if (!store) {
        this.loaded = true;
        return;
      }
      const { entries, logKeys, legacy } = await store.readAll();
      const removed = [];
      if (typeof store.isCurrentCacheKey === "function") {
        for (const key of Array.from(entries.keys())) {
          if (store.isCurrentCacheKey(key)) continue;
          entries.delete(key);
          removed.push(key);
        }
      }
      this.entries = entries;
      this.logCount = logKeys.length;
      this.needsCompaction = legacy || logKeys.length > MAX_LOG_KEYS;
      this.bytes = store.prune(this.entries, this.maxBytes, this.maxEntries, removed);
      if (removed.length) this.needsCompaction = true;
      this.dirty = this.needsCompaction;
      this.loaded = true;
      if (this.dirty) await this.flush();
    }

    pruneEntries() {
      const store = ROOT.CacheStore;
      if (!store) return [];
      const removed = [];
      this.bytes = store.prune(this.entries, this.maxBytes, this.maxEntries, removed);
      if (removed.length) {
        for (const key of removed) {
          this.pendingLog.delete(key);
          this.dirtyHits.delete(key);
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
      if (this.needsCompaction || this.logCount >= MAX_LOG_KEYS) {
        const removed = [];
        this.bytes = store.prune(this.entries, this.maxBytes, this.maxEntries, removed);
        if (removed.length) {
          for (const key of removed) this.pendingLog.delete(key);
        }
        this.pendingLog.clear();
        this.dirtyHits.clear();
        this.clearHitTimer();
        await store.writeSnapshot(this.entries);
        this.logCount = 0;
        this.needsCompaction = false;
        this.dirty = false;
        return;
      }
      if (this.dirtyHits.size) {
        const now = Date.now();
        for (const key of this.dirtyHits) {
          const entry = this.entries.get(key);
          if (!entry || entry.value == null || (entry.expiresAt && entry.expiresAt <= now)) continue;
          this.pendingLog.set(key, entry);
        }
        this.dirtyHits.clear();
        this.clearHitTimer();
      }
      if (!this.pendingLog.size) {
        this.dirty = false;
        return;
      }
      const text = store.encodeRows(this.pendingLog);
      this.pendingLog.clear();
      const key = `${store.LOG_PREFIX}${this.session}-${this.seq++}`;
      await localCall("set", { [key]: text });
      this.logCount += 1;
      if (text.length > LOG_ROLL_CHARS || this.logCount >= MAX_LOG_KEYS) this.needsCompaction = true;
      this.dirty = this.pendingLog.size > 0 || this.needsCompaction;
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
            this.entries.delete(key);
            this.pendingLog.delete(key);
            expired = true;
          }
          continue;
        }
        entry.updatedAt = now;
        entry.hits = (entry.hits || 0) + 1;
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
      }
      if (this.needsCompaction) await this.flush();
      else if (this.dirtyHits.size) this.scheduleHitPersist();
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
        const entry = {
          value: item.value,
          updatedAt: now,
          expiresAt: now + ttlMs,
          hits: (existing && existing.hits) || 0,
        };
        this.entries.set(item.key, entry);
        this.pendingLog.set(item.key, entry);
        this.dirtyHits.delete(item.key);
        changed = true;
      }
      if (!changed) return { ok: true };
      this.dirty = true;
      const removed = this.pruneEntries();
      if (removed.length) await this.flush();
      else this.schedulePersist();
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
        this.entries.delete(key);
        this.pendingLog.delete(key);
        this.dirtyHits.delete(key);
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
      this.dirtyHits.clear();
      this.bytes = 0;
      this.logCount = 0;
      this.dirty = false;
      this.needsCompaction = false;
      if (ROOT.CacheStore) await ROOT.CacheStore.removeAll();
      return { ok: true };
    }

    async stats() {
      await this.ensureLoaded();
      const now = Date.now();
      let count = 0;
      let bytes = 0;
      const store = ROOT.CacheStore;
      this.entries.forEach((entry, key) => {
        if (!entry || entry.value == null || entry.value === NEGATIVE) return;
        if (entry.expiresAt && entry.expiresAt <= now) return;
        count += 1;
        bytes += store ? store.entryBytes(key, entry.value, entry) : 0;
      });
      return {
        ok: true,
        count,
        bytes,
        maxEntries: this.maxEntries,
        maxBytes: this.maxBytes,
      };
    }
  }

  ROOT.CacheService = CacheService;
})();
