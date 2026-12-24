import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve(process.cwd(), "translation/TranslationManager.js"), "utf8");
const managers = [];
let backend = null;
let previousChrome;

function createFakeCacheBackend() {
  const entries = new Map();
  const messages = [];
  return {
    entries,
    messages,
    sendMessage(message, callback) {
      const respond = (payload) => {
        callback?.(payload);
      };
      messages.push(message);
      const now = Date.now();
      if (message?.type === "bte:cacheGet") {
        const out = {};
        for (const key of message.keys || []) {
          const entry = entries.get(key);
          if (!entry || entry.value == null || (entry.expiresAt && entry.expiresAt <= now)) continue;
          entry.updatedAt = now;
          entry.hits = (entry.hits || 0) + 1;
          out[key] = { ...entry };
        }
        const response = { ok: true, entries: out };
        respond(response);
        return;
      }
      if (message?.type === "bte:cachePut") {
        for (const item of message.entries || []) {
          const existing = entries.get(item.key);
          entries.set(item.key, {
            value: item.value,
            updatedAt: now,
            expiresAt: now + (Number.isFinite(item.ttlMs) ? item.ttlMs : 0),
            hits: (existing && existing.hits) || 0,
          });
        }
        const response = { ok: true };
        respond(response);
        return;
      }
      if (message?.type === "bte:cacheClear") {
        entries.clear();
        const response = { ok: true };
        respond(response);
        return;
      }
      if (message?.type === "bte:cacheDropLanguages") {
        for (const key of Array.from(entries.keys())) {
          if (String(key).split("::")[3] !== message.targetLanguage) entries.delete(key);
        }
        const response = { ok: true };
        respond(response);
        return;
      }
      if (message?.type === "bte:cacheStats") {
        const response = { ok: true, count: entries.size, bytes: 0 };
        respond(response);
        return;
      }
      const response = { ok: true };
      respond(response);
    },
  };
}

beforeEach(() => {
  previousChrome = globalThis.chrome;
  backend = createFakeCacheBackend();
  globalThis.chrome = {
    runtime: {
      sendMessage(message, callback) {
        backend.sendMessage(message, callback);
      },
    },
  };
});

function makeSettings({
  enabledServices = ["google", "microsoft"],
  deeplApiKey = "",
} = {}) {
  return {
    enabled: true,
    targetLanguage: "en",
    serviceOrder: ["google", "microsoft", "yandex", "deepl", "baidu", "youdao", "papago"],
    enabledServices,
    cache: {
      enabled: true,
      ttlMs: 7 * 24 * 60 * 60 * 1000,
      maxEntries: 2000,
      maxBytes: 4 * 1024 * 1024,
    },
    learn: { properNouns: false },
    deepl: {
      apiKey: deeplApiKey,
      endpointMode: "auto",
    },
    microsoft: { apiKey: "", region: "", useAzure: false },
    baidu: { appid: "", secret: "" },
    youdao: { appKey: "", appSecret: "" },
    papago: { clientId: "", clientSecret: "" },
  };
}

function createManager(TranslationManager, settings) {
  const manager = new TranslationManager({
    async initialize() {
      return settings;
    },
    onChange() {
      return () => {};
    },
  });
  managers.push(manager);
  return manager;
}

function createHarness({
  enabledServices = ["google", "microsoft"],
  googleFails = false,
  microsoftFails = false,
  deeplFails = false,
  deeplApiKey = "",
  handlers = {},
} = {}) {
  window.BTE = {};
  const state = {
    googleCalls: 0,
    microsoftCalls: 0,
    deeplCalls: 0,
    googleFails,
    microsoftFails,
    deeplFails,
  };

  class FakeGoogle {
    lastError = "google unavailable";
    async translate(texts) {
      state.googleCalls += 1;
      if (handlers.google) return handlers.google(texts, state);
      if (state.googleFails) throw new Error("google unavailable");
      return texts.map((text) => `G:${text}`);
    }
  }

  class FakeMicrosoft {
    lastError = "microsoft unavailable";
    async translate(texts) {
      state.microsoftCalls += 1;
      if (handlers.microsoft) return handlers.microsoft(texts, state);
      if (state.microsoftFails) throw new Error("microsoft unavailable");
      return texts.map((text) => `M:${text}`);
    }
  }

  class FakeDeepL {
    lastError = "deepl unavailable";
    async translate(texts) {
      state.deeplCalls += 1;
      if (handlers.deepl) return handlers.deepl(texts, state);
      if (state.deeplFails) throw new Error("deepl unavailable");
      return texts.map((text) => `D:${text}`);
    }
  }

  new Function("window", source)(window);
  window.BTE.GoogleEngine = FakeGoogle;
  window.BTE.MicrosoftEngine = FakeMicrosoft;
  window.BTE.DeepLEngine = FakeDeepL;

  const TranslationManager = window.BTE.TranslationManager;
  const settings = makeSettings({ enabledServices, deeplApiKey });
  const manager = createManager(TranslationManager, settings);
  return { manager, settings, state, TranslationManager, backend };
}

afterEach(() => {
  managers.forEach((manager) => manager.destroy());
  managers.length = 0;
  if (previousChrome === undefined) delete globalThis.chrome;
  else globalThis.chrome = previousChrome;
  previousChrome = undefined;
  backend = null;
});

describe("TranslationManager fallback caching", () => {
  it("stores fallback translations only under the service that produced them and reuses them in-session", async () => {
    const { manager, state, backend } = createHarness({ googleFails: true });

    const first = await manager.translateMany(["你好"], { area: "page" });
    expect(first[0].translation).toBe("M:你好");
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);

    const googleKey = "v1::google::auto::en::你好";
    const microsoftKey = "v1::microsoft::auto::en::你好";
    expect(manager.sessionCache.has(googleKey)).toBe(false);
    expect(manager.sessionCache.get(microsoftKey).value).toBe("M:你好");
    expect(backend.entries.has(googleKey)).toBe(false);
    expect(backend.entries.get(microsoftKey).value).toBe("M:你好");

    const second = await manager.translateMany(["你好"], { area: "page" });
    expect(second[0]).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
      fromCache: true,
    });
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);

    expect(manager.peekCached("你好", { area: "page" })).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
    });
  });

  it("reuses persistent fallback entries after reload while keeping actual-engine keys", async () => {
    const { manager, settings, state, TranslationManager, backend } = createHarness({ googleFails: true });

    await manager.translateMany(["你好"], { area: "page" });
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);

    const reloaded = createManager(TranslationManager, settings);
    expect(reloaded.peekCached("你好", { area: "page" }).translation).toBeNull();

    state.googleFails = false;
    const afterReload = await reloaded.translateMany(["你好"], { area: "page" });
    expect(afterReload[0]).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
      fromCache: true,
    });
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);
    expect(backend.entries.get("v1::google::auto::en::你好")).toBeUndefined();
    expect(backend.entries.get("v1::microsoft::auto::en::你好").value).toBe("M:你好");
  });

  it("caches a later fallback service under its own key after earlier fallbacks fail", async () => {
    const { manager, settings, state, TranslationManager, backend } = createHarness({
      enabledServices: ["google", "microsoft", "deepl"],
      googleFails: true,
      microsoftFails: true,
      deeplApiKey: "test-key",
    });

    const result = await manager.translateMany(["你好"], { area: "page" });
    expect(result[0].translation).toBe("D:你好");
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);
    expect(state.deeplCalls).toBe(1);

    expect(manager.sessionCache.has("v1::google::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.has("v1::microsoft::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.get("v1::deepl::auto::en::你好").value).toBe("D:你好");
    expect(backend.entries.has("v1::google::auto::en::你好")).toBe(false);
    expect(backend.entries.has("v1::microsoft::auto::en::你好")).toBe(false);
    expect(backend.entries.get("v1::deepl::auto::en::你好").value).toBe("D:你好");

    const reloaded = createManager(TranslationManager, settings);
    expect(reloaded.peekCached("你好", { area: "page" }).translation).toBeNull();

    state.googleFails = false;
    const afterReload = await reloaded.translateMany(["你好"], { area: "page" });
    expect(afterReload[0]).toMatchObject({
      translation: "D:你好",
      engine: "deepl",
      fromCache: true,
    });
    expect(state.googleCalls).toBe(1);
  });

  it("attributes each item in a partially failed batch to the engine that translated it", async () => {
    const { manager, state, backend } = createHarness({
      handlers: {
        google(texts) {
          const out = texts.map((text) => (text === "你好" ? "G:你好" : null));
          out.partialFailure = true;
          return out;
        },
        microsoft(texts) {
          return texts.map((text) => `M:${text}`);
        },
      },
    });

    const result = await manager.translateMany(["你好", "世界"], { area: "page" });
    expect(result.map((item) => item.translation)).toEqual(["G:你好", "M:世界"]);
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);

    expect(manager.sessionCache.has("v1::google::auto::en::你好")).toBe(true);
    expect(manager.sessionCache.has("v1::microsoft::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.has("v1::google::auto::en::世界")).toBe(false);
    expect(manager.sessionCache.has("v1::microsoft::auto::en::世界")).toBe(true);
    expect(backend.entries.has("v1::google::auto::en::世界")).toBe(false);
    expect(backend.entries.has("v1::microsoft::auto::en::世界")).toBe(true);
  });

  it("reports the actual fallback engine for initial results and pending waiters", async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const { manager, state } = createHarness({
      handlers: {
        async google() {
          await gate;
          throw new Error("google unavailable");
        },
        microsoft(texts) {
          return texts.map((text) => `M:${text}`);
        },
      },
    });

    const first = manager.translateMany(["你好"], { area: "page" });
    await vi.waitFor(() => expect(manager.pending.size).toBe(1));
    const second = manager.translateMany(["你好"], { area: "page" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(firstResult[0]).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
      fromCache: false,
    });
    expect(secondResult[0]).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
      fromCache: false,
    });
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);
  });

  it("reports fallback as active for mixed-order batches", async () => {
    const { manager } = createHarness({
      handlers: {
        google(texts) {
          const out = texts.map((text) => (text === "你好" ? "G:你好" : null));
          out.partialFailure = true;
          return out;
        },
        microsoft(texts) {
          return texts.map((text) => `M:${text}`);
        },
      },
    });

    const result = await manager.translateMany(["你好", "世界"], { area: "page" });
    expect(result.map((item) => item.translation)).toEqual(["G:你好", "M:世界"]);
    expect(manager.getEngineStatus()).toMatchObject({
      selected: "google",
      active: "microsoft",
      fellBack: true,
      ok: true,
    });
  });

  it("follows enabled service order for fallbacks and caches under the active service", async () => {
    const { manager, state, backend } = createHarness({
      enabledServices: ["deepl", "google", "microsoft"],
      deeplApiKey: "test-key",
      deeplFails: true,
    });

    const first = await manager.translateMany(["你好"], { area: "page" });
    expect(first[0]).toMatchObject({
      translation: "G:你好",
      engine: "google",
      fromCache: false,
    });
    expect(state.deeplCalls).toBe(1);
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(0);

    expect(manager.sessionCache.has("v1::deepl::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.get("v1::google::auto::en::你好").value).toBe("G:你好");
    expect(backend.entries.has("v1::deepl::auto::en::你好")).toBe(false);
    expect(backend.entries.get("v1::google::auto::en::你好").value).toBe("G:你好");

    const second = await manager.translateMany(["你好"], { area: "page" });
    expect(second[0]).toMatchObject({
      translation: "G:你好",
      engine: "google",
      fromCache: true,
    });
    expect(state.deeplCalls).toBe(1);
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(0);
    expect(manager.peekCached("你好", { area: "page" })).toMatchObject({
      translation: "G:你好",
      engine: "google",
    });
  });

  it("falls through to the next enabled service only after earlier ones fail", async () => {
    const { manager, state, backend } = createHarness({
      enabledServices: ["deepl", "google", "microsoft"],
      deeplApiKey: "test-key",
      deeplFails: true,
      googleFails: true,
    });

    const result = await manager.translateMany(["你好"], { area: "page" });
    expect(result[0]).toMatchObject({
      translation: "M:你好",
      engine: "microsoft",
      fromCache: false,
    });
    expect(state.deeplCalls).toBe(1);
    expect(state.googleCalls).toBe(1);
    expect(state.microsoftCalls).toBe(1);

    expect(manager.sessionCache.has("v1::deepl::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.has("v1::google::auto::en::你好")).toBe(false);
    expect(manager.sessionCache.get("v1::microsoft::auto::en::你好").value).toBe("M:你好");
    expect(backend.entries.has("v1::google::auto::en::你好")).toBe(false);
    expect(backend.entries.get("v1::microsoft::auto::en::你好").value).toBe("M:你好");
  });

  it("uses list order and allows disabling fallbacks", async () => {
    const microsoftFirst = createHarness({
      enabledServices: ["microsoft", "google"],
    });
    const microsoftResult = await microsoftFirst.manager.translateMany(["你好"], { area: "page" });
    expect(microsoftResult[0]).toMatchObject({ translation: "M:你好", engine: "microsoft" });
    expect(microsoftFirst.state.googleCalls).toBe(0);
    expect(microsoftFirst.state.microsoftCalls).toBe(1);

    const deeplThenMicrosoft = createHarness({
      enabledServices: ["deepl", "microsoft"],
      deeplApiKey: "test-key",
      deeplFails: true,
    });
    const microsoftFallback = await deeplThenMicrosoft.manager.translateMany(["世界"], { area: "page" });
    expect(microsoftFallback[0]).toMatchObject({ translation: "M:世界", engine: "microsoft" });
    expect(deeplThenMicrosoft.state.googleCalls).toBe(0);
    expect(deeplThenMicrosoft.state.microsoftCalls).toBe(1);

    const noFallback = createHarness({
      enabledServices: ["deepl"],
      deeplApiKey: "test-key",
      deeplFails: true,
    });
    const failedResult = await noFallback.manager.translateMany(["再见"], { area: "page" });
    expect(failedResult[0].translation).toBeNull();
    expect(noFallback.state.googleCalls).toBe(0);
    expect(noFallback.state.microsoftCalls).toBe(0);
  });

  it("enforces the session cache byte cap during bursts and evicts least-recently-used entries", async () => {
    const { manager } = createHarness();
    await manager.initialize();
    manager.SESSION_MAX_BYTES = 1500;
    manager.SESSION_TARGET_BYTES = 1100;
    manager._lastSessionSweep = Date.now();
    const key = (suffix) => `v1::google::auto::en::${suffix}`;
    const value = "x".repeat(200);
    manager.storeCache(key("a"), value);
    manager.storeCache(key("b"), value);
    manager.storeCache(key("c"), value);
    expect(manager.sessionBytes).toBeLessThanOrEqual(manager.SESSION_MAX_BYTES);
    manager.lookupSessionCache(key("a"));
    manager.storeCache(key("d"), value);
    expect(manager.sessionBytes).toBeLessThanOrEqual(manager.SESSION_MAX_BYTES);
    expect(manager.sessionCache.has(key("a"))).toBe(true);
    expect(manager.sessionCache.has(key("b"))).toBe(false);
    expect(manager.sessionCache.has(key("c"))).toBe(false);
    expect(manager.sessionCache.has(key("d"))).toBe(true);
  });

  it("deduplicates and chunks background cache key lookups", async () => {
    const { manager, backend } = createHarness();
    await manager.initialize();
    const keys = Array.from({ length: 650 }, (_, index) => `v1::google::auto::en::item-${index}`);
    await manager.fetchPersistentEntries(keys.concat(keys));
    const gets = backend.messages.filter((message) => message?.type === "bte:cacheGet");
    expect(gets).toHaveLength(3);
    expect(gets.map((message) => message.keys.length)).toEqual([300, 300, 50]);
    expect(new Set(gets.flatMap((message) => message.keys)).size).toBe(650);
  });

  it("batches cache writes into one background put message", async () => {
    const { manager, backend } = createHarness();
    const results = await manager.translateMany(["你好", "世界", "再见"], { area: "page" });
    expect(results.map((item) => item.translation)).toEqual(["G:你好", "G:世界", "G:再见"]);
    await manager.flushPersist();
    const puts = backend.messages.filter((message) => message?.type === "bte:cachePut");
    expect(puts).toHaveLength(1);
    expect(puts[0].entries.map((entry) => entry.key)).toEqual([
      "v1::google::auto::en::你好",
      "v1::google::auto::en::世界",
      "v1::google::auto::en::再见",
    ]);
    expect(backend.entries.size).toBe(3);
    expect(backend.messages.some((message) => message?.type === "bte:cacheFlush")).toBe(true);
  });

  it("queries persistent entries from background without preloading them into a new tab", async () => {
    const { manager, settings, TranslationManager, state, backend } = createHarness();
    await manager.initialize();
    backend.entries.set("v1::google::auto::en::你好", {
      value: "CACHED:你好",
      updatedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      hits: 0,
    });

    const reloaded = createManager(TranslationManager, settings);
    await reloaded.initialize();
    expect(reloaded.memoryCache.has("v1::google::auto::en::你好")).toBe(false);
    expect(reloaded.peekCached("你好", { area: "page" }).translation).toBeNull();

    const result = await reloaded.translateMany(["你好"], { area: "page" });
    expect(result[0]).toMatchObject({
      translation: "CACHED:你好",
      engine: "google",
      fromCache: true,
    });
    expect(state.googleCalls).toBe(0);
    expect(backend.messages.some((message) => message?.type === "bte:cacheGet")).toBe(true);
    expect(reloaded.memoryCache.has("v1::google::auto::en::你好")).toBe(true);
  });

  it("ignores fallback negative-cache sentinels and expires session negatives quickly", async () => {
    const { manager, state } = createHarness();
    await manager.initialize();
    manager.storeNegativeCache("v1::microsoft::auto::en::你好");

    expect(manager.peekCached("你好", { area: "page" }).translation).toBeNull();
    const result = await manager.translateMany(["你好"], { area: "page" });
    expect(result[0]).toMatchObject({
      translation: "G:你好",
      engine: "google",
      fromCache: false,
    });
    expect(state.googleCalls).toBe(1);

    const key = "v1::google::auto::en::过期";
    manager.storeNegativeCache(key);
    const entry = manager.sessionCache.get(key);
    expect(entry.expiresAt).toBeGreaterThan(Date.now());
    expect(entry.expiresAt).toBeLessThanOrEqual(Date.now() + 2 * 60 * 1000 + 100);
    entry.at = Date.now() - 3 * 60 * 1000;
    entry.expiresAt = Date.now() - 1;
    expect(manager.lookupSessionCache(key)).toBeUndefined();
  });
});
