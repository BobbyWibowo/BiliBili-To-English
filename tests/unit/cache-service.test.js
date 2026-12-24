import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const cacheStoreSource = readFileSync(resolve(process.cwd(), "translation/cacheStore.js"), "utf8");
const cacheServiceSource = readFileSync(resolve(process.cwd(), "translation/cacheService.js"), "utf8");

function createStorage() {
  const local = {};
  const sync = {};
  const chrome = {
    storage: {
      local: {
        get(keys, callback) {
          if (keys == null) {
            const all = { ...local };
            callback(all);
            return;
          }
          const output = {};
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            if (Object.prototype.hasOwnProperty.call(local, key)) output[key] = local[key];
          }
          callback(output);
        },
        set(payload, callback) {
          Object.assign(local, payload);
          callback?.();
        },
        remove(keys, callback) {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete local[key];
          callback?.();
        },
      },
      sync: {
        get(keys, callback) {
          const output = {};
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            if (Object.prototype.hasOwnProperty.call(sync, key)) output[key] = sync[key];
          }
          callback(output);
        },
      },
    },
  };
  return { chrome, local, sync };
}

function loadServices(chrome) {
  globalThis.chrome = chrome;
  window.BTE = {};
  new Function("window", cacheStoreSource)(window);
  new Function("window", cacheServiceSource)(window);
  return { CacheService: window.BTE.CacheService, CacheStore: window.BTE.CacheStore };
}

let previousChrome;
beforeEach(() => {
  previousChrome = globalThis.chrome;
});
afterEach(() => {
  if (previousChrome === undefined) delete globalThis.chrome;
  else globalThis.chrome = previousChrome;
});

describe("background CacheService", () => {
  it("persists puts, updates hits on gets, and reloads from storage", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();

    const ttlMs = 60 * 60 * 1000;
    await service.put([
      { key: "v1::google@2::auto::en::你好", value: "Hello", ttlMs },
      { key: "v1::microsoft@2::auto::en::世界", value: "World", ttlMs },
    ]);
    expect(service.entries.size).toBe(2);
    const got = await service.get(["v1::google@2::auto::en::你好", "missing"]);
    expect(got).toMatchObject({
      ok: true,
      entries: {
        "v1::google@2::auto::en::你好": { value: "Hello", hits: 1 },
      },
    });
    expect(got.entries.missing).toBeUndefined();
    await service.flush();
    expect(Object.keys(local).some((key) => key.startsWith(CacheStore.LOG_PREFIX))).toBe(true);

    const reloaded = new CacheService();
    const stats = await reloaded.stats();
    expect(stats).toMatchObject({ ok: true, count: 2, maxEntries: 80000, maxBytes: 10 * 1024 * 1024 });
    expect(stats.bytes).toBeGreaterThan(0);
    const again = await reloaded.get(["v1::google@2::auto::en::你好"]);
    expect(again.entries["v1::google@2::auto::en::你好"]).toMatchObject({
      value: "Hello",
      hits: 2,
    });
  });

  it("prunes evicted entries durably when limits are exceeded", async () => {
    const { chrome, local, sync } = createStorage();
    sync.bteSettingsV2 = {
      cache: {
        enabled: true,
        ttlMs: 365 * 24 * 60 * 60 * 1000,
        maxEntries: 100,
        maxBytes: 10 * 1024 * 1024,
      },
    };
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();
    for (let i = 0; i < 105; i += 1) {
      await service.put([{ key: `v1::google@2::auto::en::item-${i}`, value: `T${i}`, ttlMs: 60_000 }]);
    }
    await service.flush();
    expect(service.entries.size).toBeLessThanOrEqual(100);
    expect(service.entries.has("v1::google@2::auto::en::item-0")).toBe(false);
    expect(service.entries.has("v1::google@2::auto::en::item-104")).toBe(true);
    expect(local[CacheStore.BASE_KEY]).toBeTruthy();
    const rows = JSON.parse(local[CacheStore.BASE_KEY]);
    expect(rows.length).toBeLessThanOrEqual(100);
    expect(rows.some((row) => row[0] === "v1::google@2::auto::en::item-0")).toBe(false);
    const serialized = Object.values(local)
      .filter((value) => typeof value === "string")
      .join("\n");
    expect(serialized).not.toContain("v1::google@2::auto::en::item-0");

    const reloaded = new CacheService();
    await reloaded.ensureLoaded();
    expect(reloaded.entries.size).toBeLessThanOrEqual(100);
    expect(reloaded.entries.has("v1::google@2::auto::en::item-0")).toBe(false);
    expect(reloaded.entries.has("v1::google@2::auto::en::item-104")).toBe(true);
  });

  it("defers hit metadata writes and coalesces them into the next flush", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();
    await service.put([
      { key: "v1::google@2::auto::en::你好", value: "Hello", ttlMs: 60_000 },
    ]);
    await service.flush();
    const logKeysBefore = Object.keys(local).filter((key) => key.startsWith(CacheStore.LOG_PREFIX)).length;
    expect(logKeysBefore).toBe(1);

    for (let i = 0; i < 5; i += 1) {
      const got = await service.get(["v1::google@2::auto::en::你好"]);
      expect(got.entries["v1::google@2::auto::en::你好"].hits).toBe(i + 1);
    }
    expect(service.pendingLog.size).toBe(0);
    expect(service.dirtyHits.size).toBe(1);
    const logKeysAfterGets = Object.keys(local).filter((key) => key.startsWith(CacheStore.LOG_PREFIX)).length;
    expect(logKeysAfterGets).toBe(logKeysBefore);

    await service.flush();
    expect(service.dirtyHits.size).toBe(0);
    const logKeysAfterFlush = Object.keys(local).filter((key) => key.startsWith(CacheStore.LOG_PREFIX)).length;
    expect(logKeysAfterFlush).toBe(logKeysBefore + 1);
    const reloaded = new CacheService();
    const again = await reloaded.get(["v1::google@2::auto::en::你好"]);
    expect(again.entries["v1::google@2::auto::en::你好"].hits).toBe(6);
  });

  it("drops entries with older cache key versions on load", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    local[CacheStore.BASE_KEY] = CacheStore.encodeRows(
      new Map([
        [
          "v1::google@2::auto::en::current",
          { value: "current", updatedAt: 4, expiresAt: 0, hits: 0 },
        ],
        [
          "v1::deepl::auto::en::unaffected",
          { value: "unaffected", updatedAt: 3, expiresAt: 0, hits: 0 },
        ],
        ["v1::google::auto::en::old", { value: "old", updatedAt: 2, expiresAt: 0, hits: 0 }],
        ["v1::microsoft::auto::en::old", { value: "old", updatedAt: 1, expiresAt: 0, hits: 0 }],
        ["google::auto::en::old", { value: "old", updatedAt: 0, expiresAt: 0, hits: 0 }],
      ])
    );
    const service = new CacheService();
    await service.ensureLoaded();
    expect(service.entries.has("v1::google@2::auto::en::current")).toBe(true);
    expect(service.entries.has("v1::deepl::auto::en::unaffected")).toBe(true);
    expect(service.entries.has("v1::google::auto::en::old")).toBe(false);
    expect(service.entries.has("v1::microsoft::auto::en::old")).toBe(false);
    expect(service.entries.has("google::auto::en::old")).toBe(false);
    const rows = JSON.parse(local[CacheStore.BASE_KEY]);
    expect(rows.map((row) => row[0]).sort()).toEqual([
      "v1::deepl::auto::en::unaffected",
      "v1::google@2::auto::en::current",
    ]);
  });

  it("removes expired entries durably and handles language drops, stats, and clear", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();
    await service.put([
      { key: "v1::google@2::auto::en::你好", value: "Hello", ttlMs: 60_000 },
      { key: "v1::google@2::auto::fr::你好", value: "Bonjour", ttlMs: 60_000 },
      { key: "v1::google@2::auto::en::__BTE_NO_TRANSLATION__", value: "__BTE_NO_TRANSLATION__", ttlMs: 60_000 },
    ]);
    expect(await service.stats()).toMatchObject({ ok: true, count: 2 });

    await service.dropLanguages("en");
    expect(service.entries.has("v1::google@2::auto::en::你好")).toBe(true);
    expect(service.entries.has("v1::google@2::auto::fr::你好")).toBe(false);
    expect(service.entries.has("v1::google@2::auto::en::__BTE_NO_TRANSLATION__")).toBe(true);

    service.entries.get("v1::google@2::auto::en::你好").expiresAt = Date.now() - 1;
    const got = await service.get(["v1::google@2::auto::en::你好"]);
    expect(got.entries["v1::google@2::auto::en::你好"]).toBeUndefined();
    expect(service.entries.has("v1::google@2::auto::en::你好")).toBe(false);
    await service.flush();
    expect(local[CacheStore.BASE_KEY]).toBeTruthy();
    expect(JSON.parse(local[CacheStore.BASE_KEY]).some((row) => row[0] === "v1::google@2::auto::en::你好")).toBe(false);

    await service.clear();
    expect(service.entries.size).toBe(0);
    expect(Object.keys(local).filter((key) => CacheStore.isCacheKey(key))).toEqual([]);
  });

  it("loads a seeded blob without running a full prune scan when under limits", async () => {
    const { chrome, local, sync } = createStorage();
    sync.bteSettingsV2 = {
      cache: { enabled: true, ttlMs: 60_000, maxEntries: 1000, maxBytes: 4 * 1024 * 1024 },
    };
    const { CacheService, CacheStore } = loadServices(chrome);
    const seeded = new Map([
      ["v1::google@2::auto::en::a", { value: "Hello", updatedAt: 10, expiresAt: 0, hits: 1 }],
      ["v1::google@2::auto::en::b", { value: "World", updatedAt: 20, expiresAt: 0, hits: 2 }],
    ]);
    local[CacheStore.BASE_KEY] = CacheStore.encodeRows(seeded);
    let pruneCalls = 0;
    const originalPrune = window.BTE.CacheStore.prune;
    window.BTE.CacheStore.prune = (...args) => {
      pruneCalls += 1;
      return originalPrune(...args);
    };
    const service = new CacheService();
    await service.ensureLoaded();
    expect(pruneCalls).toBe(0);
    const stats = await service.stats();
    expect(stats).toMatchObject({ ok: true, count: 2 });
    let expectedBytes = 0;
    seeded.forEach((entry, key) => {
      expectedBytes += CacheStore.entryBytes(key, entry.value, entry);
    });
    expect(stats.bytes).toBe(expectedBytes);
    expect(service.bytes).toBe(expectedBytes);
  });

  it("tracks accounting incrementally without pruning while under limits", async () => {
    const { chrome, sync } = createStorage();
    sync.bteSettingsV2 = {
      cache: { enabled: true, ttlMs: 60_000, maxEntries: 1000, maxBytes: 4 * 1024 * 1024 },
    };
    const { CacheService, CacheStore } = loadServices(chrome);
    let pruneCalls = 0;
    const originalPrune = window.BTE.CacheStore.prune;
    window.BTE.CacheStore.prune = (...args) => {
      pruneCalls += 1;
      return originalPrune(...args);
    };
    const service = new CacheService();
    await service.ensureLoaded();
    pruneCalls = 0;
    const key = "v1::google@2::auto::en::a";
    const negativeKey = "v1::google@2::auto::en::__BTE_NO_TRANSLATION__";
    await service.put([
      { key, value: "Hello", ttlMs: 60_000 },
      { key: negativeKey, value: "__BTE_NO_TRANSLATION__", ttlMs: 60_000 },
    ]);
    expect(pruneCalls).toBe(0);
    let stats = await service.stats();
    expect(stats.count).toBe(1);
    expect(stats.bytes).toBe(CacheStore.entryBytes(key, "Hello", service.entries.get(key)));
    expect(service.bytes).toBeGreaterThan(stats.bytes);

    await service.get([key]);
    stats = await service.stats();
    expect(stats.count).toBe(1);
    expect(stats.bytes).toBe(CacheStore.entryBytes(key, "Hello", service.entries.get(key)));

    service.entries.get(key).expiresAt = Date.now() - 1;
    await service.get([key]);
    stats = await service.stats();
    expect(stats.count).toBe(0);
    expect(stats.bytes).toBe(0);
    expect(service.entries.has(key)).toBe(false);
    expect(service.entries.has(negativeKey)).toBe(true);
    if (service.persistTimer) {
      clearTimeout(service.persistTimer);
      service.persistTimer = null;
    }
  });

  it("does not block expired get lookups on a slow persistence flush", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();
    const key = "v1::google@2::auto::en::expired";
    await service.put([{ key, value: "Old", ttlMs: 60_000 }]);
    await service.flush();
    service.entries.get(key).expiresAt = Date.now() - 1;

    const originalSet = chrome.storage.local.set;
    let pendingSet = null;
    chrome.storage.local.set = (payload, callback) => {
      pendingSet = { payload, callback };
    };
    const got = await Promise.race([
      service.get([key]),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 100)),
    ]);
    expect(got).not.toBe("timeout");
    expect(got).toEqual({ ok: true, entries: {} });
    expect(service.needsCompaction).toBe(true);
    if (service.persistTimer) {
      clearTimeout(service.persistTimer);
      service.persistTimer = null;
    }
    chrome.storage.local.set = originalSet;
    expect(pendingSet).toBeNull();
    await service.flush();
    expect(local[CacheStore.BASE_KEY]).toBeTruthy();
    expect(JSON.parse(local[CacheStore.BASE_KEY]).some((row) => row[0] === key)).toBe(false);
  });

  it("persists hits as compact metadata-only log rows", async () => {
    const { chrome, local } = createStorage();
    const { CacheService, CacheStore } = loadServices(chrome);
    const service = new CacheService();
    await service.ensureLoaded();
    const key = "v1::google@2::auto::en::你好";
    await service.put([{ key, value: "Hello", ttlMs: 60_000 }]);
    await service.flush();
    const logsBefore = Object.keys(local).filter((name) => name.startsWith(CacheStore.LOG_PREFIX));
    expect(logsBefore).toHaveLength(1);

    for (let i = 0; i < 3; i += 1) await service.get([key]);
    await service.flush();
    const logsAfter = Object.keys(local).filter((name) => name.startsWith(CacheStore.LOG_PREFIX));
    expect(logsAfter).toHaveLength(2);
    const hitLogKey = logsAfter.find((name) => !logsBefore.includes(name));
    const hitText = local[hitLogKey];
    expect(hitText).not.toContain("Hello");
    const hitRows = JSON.parse(hitText);
    expect(hitRows).toHaveLength(1);
    expect(hitRows[0][0]).toBe(key);
    expect(hitRows[0]).toHaveLength(3);
    expect(hitRows[0][2]).toBe(3);

    const reloaded = new CacheService();
    const got = await reloaded.get([key]);
    expect(got.entries[key]).toMatchObject({ value: "Hello", hits: 4 });
  });
});
