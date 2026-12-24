import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const cacheStoreSource = readFileSync(resolve(process.cwd(), "translation/cacheStore.js"), "utf8");

function loadCacheStore() {
  window.BTE = {};
  new Function("window", cacheStoreSource)(window);
  return window.BTE.CacheStore;
}

describe("CacheStore prune limits", () => {
  it("accounts entry bytes from the serialized cache row", () => {
    const store = loadCacheStore();
    const entry = { value: "你好", updatedAt: 123, expiresAt: 456, hits: 7 };
    const expected =
      new TextEncoder().encode(
        JSON.stringify(["v1::google::auto::en::你好", "你好", 123, 456, 7])
      ).length + 1;
    expect(store.entryBytes("v1::google::auto::en::你好", "你好", entry)).toBe(expected);
  });

  it("evicts expired entries and oldest entries when the byte budget is exceeded", () => {
    const store = loadCacheStore();
    const entries = new Map();
    entries.set("expired", { value: "old", updatedAt: 1, expiresAt: Date.now() - 1, hits: 0 });
    for (let i = 0; i < 10; i += 1) {
      entries.set(`key-${i}`, {
        value: "x".repeat(20_000),
        updatedAt: i * 1000,
        expiresAt: 0,
        hits: 0,
      });
    }

    const remaining = store.prune(entries, 128 * 1024, 10_000);
    expect(entries.has("expired")).toBe(false);
    expect(remaining).toBeLessThanOrEqual(128 * 1024);
    expect(entries.has("key-0")).toBe(false);
    expect(entries.has("key-9")).toBe(true);
  });

  it("reports evicted keys and compacts them out of base and log storage", async () => {
    const previousChrome = globalThis.chrome;
    const stores = { local: {} };
    globalThis.chrome = {
      storage: {
        local: {
          get(keys, callback) {
            if (keys == null) {
              const all = { ...stores.local };
              callback(all);
              return;
            }
            const output = {};
            for (const key of Array.isArray(keys) ? keys : [keys]) {
              if (Object.prototype.hasOwnProperty.call(stores.local, key)) output[key] = stores.local[key];
            }
            callback(output);
          },
          set(payload, callback) {
            Object.assign(stores.local, payload);
            callback?.();
          },
          remove(keys, callback) {
            for (const key of Array.isArray(keys) ? keys : [keys]) delete stores.local[key];
            callback?.();
          },
        },
      },
    };
    try {
      const store = loadCacheStore();
      const entries = new Map();
      for (let i = 0; i < 105; i += 1) {
        entries.set(`key-${i}`, { value: `T${i}`, updatedAt: i * 1000, expiresAt: 0, hits: 0 });
      }
      const removed = [];
      store.prune(new Map(entries), store.DEFAULT_MAX_BYTES, 100, removed);
      expect(removed).toContain("key-0");
      expect(removed).toContain("key-24");

      stores.local[store.BASE_KEY] = store.encodeRows(
        new Map(Array.from(entries.entries()).slice(0, 60))
      );
      stores.local[`${store.LOG_PREFIX}a`] = store.encodeRows(
        new Map(Array.from(entries.entries()).slice(60))
      );
      await store.compact(store.DEFAULT_MAX_BYTES, 100);
      expect(Object.keys(stores.local).filter((key) => key.startsWith(store.LOG_PREFIX))).toEqual([]);
      const rows = JSON.parse(stores.local[store.BASE_KEY]);
      expect(rows.length).toBeLessThanOrEqual(100);
      const keys = rows.map((row) => row[0]);
      expect(keys).not.toContain("key-0");
      expect(keys).toContain("key-104");
    } finally {
      if (previousChrome === undefined) delete globalThis.chrome;
      else globalThis.chrome = previousChrome;
    }
  });

  it("evicts oldest entries when the entry count limit is exceeded", () => {
    const store = loadCacheStore();
    const entries = new Map();
    for (let i = 0; i < 105; i += 1) {
      entries.set(`key-${i}`, {
        value: `T${i}`,
        updatedAt: i * 1000,
        expiresAt: 0,
        hits: 0,
      });
    }

    const remaining = store.prune(entries, store.DEFAULT_MAX_BYTES, 100);
    expect(entries.size).toBeLessThanOrEqual(100);
    expect(entries.size).toBeLessThan(105);
    expect(remaining).toBeLessThanOrEqual(store.DEFAULT_MAX_BYTES);
    expect(entries.has("key-0")).toBe(false);
    expect(entries.has("key-104")).toBe(true);
    expect(store.DEFAULT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(store.DEFAULT_MAX_ENTRIES).toBe(80_000);
  });
});

describe("CacheStore accounting and hybrid logs", () => {
  it("computes exact entry bytes for escaped, unicode, and surrogate strings", () => {
    const store = loadCacheStore();
    const encoder = new TextEncoder();
    const samples = ["", "plain", "这是中文", "a\"b\\c\n\t", "😀", "\ud800", "\udc00", "\u0001", "é", "日本語"];
    for (const key of samples) {
      for (const value of samples) {
        const entry = { updatedAt: 1234567890123, expiresAt: 0, hits: 7 };
        const expected =
          encoder.encode(JSON.stringify([key, value, entry.updatedAt, entry.expiresAt, entry.hits])).length + 1;
        expect(store.entryBytes(key, value, entry)).toBe(expected);
      }
    }
  });

  it("matches full row accounting across base rows, value logs, hit logs, negative and expired rows", () => {
    const store = loadCacheStore();
    const now = Date.now();
    const base = new Map([
      ["v1::google::auto::en::a", { value: "Hello", updatedAt: 100, expiresAt: 0, hits: 1 }],
      ["v1::google::auto::en::b", { value: "__BTE_NO_TRANSLATION__", updatedAt: 120, expiresAt: 0, hits: 2 }],
      ["v1::google::auto::en::expired", { value: "Old", updatedAt: 80, expiresAt: now - 1000, hits: 0 }],
      ["v1::google::auto::en::c", { value: "你好 \"x\"", updatedAt: 90, expiresAt: 0, hits: 0 }],
    ]);
    const valueLog = JSON.stringify([
      ["v1::google::auto::en::a", "Hi", 200, 0, 5],
      ["v1::google::auto::en::new", "New", 150, 0, 0],
    ]);
    const hitLog = JSON.stringify([
      ["v1::google::auto::en::new", 300, 4],
      ["v1::google::auto::en::a", 250, 2],
      ["v1::google::auto::en::missing", 999, 10],
    ]);
    const data = {
      [store.BASE_KEY]: store.encodeRows(base),
      [`${store.LOG_PREFIX}a-hit`]: hitLog,
      [`${store.LOG_PREFIX}b-value`]: valueLog,
    };

    const decoded = store.decodeAll(data);
    expect(Array.from(decoded.entries.keys()).sort()).toEqual([
      "v1::google::auto::en::a",
      "v1::google::auto::en::b",
      "v1::google::auto::en::c",
      "v1::google::auto::en::new",
    ]);
    expect(decoded.entries.get("v1::google::auto::en::a")).toMatchObject({
      value: "Hi",
      updatedAt: 250,
      hits: 5,
    });
    expect(decoded.entries.get("v1::google::auto::en::new")).toMatchObject({
      value: "New",
      updatedAt: 300,
      hits: 4,
    });
    expect(decoded.logKeys).toEqual([`${store.LOG_PREFIX}a-hit`, `${store.LOG_PREFIX}b-value`]);
    expect(decoded.logChars).toBe(hitLog.length + valueLog.length);

    let expectedBytes = 0;
    decoded.entries.forEach((entry, key) => {
      expectedBytes += store.entryBytes(key, entry.value, entry);
    });
    const expectedStats = store.stats(decoded.entries);
    expect(decoded.bytes).toBe(expectedBytes);
    expect(decoded.statsBytes).toBe(expectedStats.bytes);
    expect(decoded.statsCount).toBe(expectedStats.count);
  });

  it("applies hit rows that appear before their value log key", () => {
    const store = loadCacheStore();
    const key = "v1::google::auto::en::late";
    const data = {
      [`${store.LOG_PREFIX}a-hits`]: JSON.stringify([[key, 500, 9]]),
      [`${store.LOG_PREFIX}z-values`]: JSON.stringify([[key, "Late", 400, 0, 1]]),
    };
    const decoded = store.decodeAll(data);
    expect(decoded.entries.get(key)).toMatchObject({ value: "Late", updatedAt: 500, hits: 9 });
    expect(decoded.bytes).toBe(store.entryBytes(key, "Late", decoded.entries.get(key)));
  });
});

describe("CacheStore engine-scoped key versions", () => {
  it("versions only engines whose output semantics changed", () => {
    const store = loadCacheStore();
    expect(store.ENGINE_CACHE_VERSIONS).toEqual({ google: 2, microsoft: 2, baidu: 2 });
    for (const engine of ["google", "microsoft", "baidu"]) {
      expect(store.cacheKey(engine, "auto", "en", "你好")).toBe(`v1::${engine}@2::auto::en::你好`);
      expect(store.engineCacheVersion(engine)).toBe(2);
    }
    for (const engine of ["deepl", "azure", "yandex", "youdao", "papago"]) {
      expect(store.cacheKey(engine, "auto", "en", "你好")).toBe(`v1::${engine}::auto::en::你好`);
      expect(store.engineCacheVersion(engine)).toBe(1);
    }
  });

  it("parses engine tokens and treats only current engine versions as current", () => {
    const store = loadCacheStore();
    expect(store.parseCacheKey("v1::google@2::auto::en::a::b")).toMatchObject({
      engine: "google",
      engineVersion: 2,
      sourceLanguage: "auto",
      targetLanguage: "en",
      text: "a::b",
    });
    expect(store.parseCacheKey("v1::deepl::auto::en::你好")).toMatchObject({
      engine: "deepl",
      engineVersion: 1,
    });
    expect(store.isCurrentCacheKey("v1::google@2::auto::en::你好")).toBe(true);
    expect(store.isCurrentCacheKey("v1::google::auto::en::你好")).toBe(false);
    expect(store.isCurrentCacheKey("v1::microsoft@2::auto::en::你好")).toBe(true);
    expect(store.isCurrentCacheKey("v1::microsoft::auto::en::你好")).toBe(false);
    expect(store.isCurrentCacheKey("v1::deepl::auto::en::你好")).toBe(true);
    expect(store.isCurrentCacheKey("v1::google@1::auto::en::你好")).toBe(false);
    expect(store.isCurrentCacheKey("v2::google@2::auto::en::你好")).toBe(false);
  });
});
