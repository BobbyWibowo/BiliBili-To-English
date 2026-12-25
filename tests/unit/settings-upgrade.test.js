import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "settings/Settings.js"), "utf8");

function createChrome(initialSync = {}, initialLocal = {}) {
  const stores = {
    sync: { ...initialSync },
    local: { ...initialLocal },
  };
  const writes = [];
  const makeArea = (area) => ({
    get(keys, callback) {
      const output = {};
      for (const key of keys || []) {
        if (Object.prototype.hasOwnProperty.call(stores[area], key)) output[key] = stores[area][key];
      }
      callback(output);
    },
    set(payload, callback) {
      writes.push({ area, payload });
      Object.assign(stores[area], payload);
      callback?.();
    },
    remove(keys, callback) {
      for (const key of keys || []) delete stores[area][key];
      callback?.();
    },
  });
  return {
    chrome: {
      storage: {
        sync: makeArea("sync"),
        local: makeArea("local"),
        onChanged: { addListener() {}, removeListener() {} },
      },
      runtime: { lastError: null },
    },
    stores,
    writes,
  };
}

function loadSettingsManager(chrome) {
  window.BTE = {};
  globalThis.chrome = chrome;
  window.chrome = chrome;
  new Function("window", source)(window);
  return window.BTE.SettingsManager;
}

afterEach(() => {
  delete globalThis.chrome;
  delete window.chrome;
  delete window.BTE;
});

describe("SettingsManager upgrade writes", () => {
  it("does not rewrite sync/local storage when defaults only add missing fields", async () => {
    const oldStored = {
      enabled: true,
      targetLanguage: "en",
      engine: "google",
      learn: {
        blurCaption: false,
        hoverTranslate: false,
        fitText: false,
        properNouns: false,
      },
    };
    const { chrome, writes } = createChrome({ bteSettingsV2: oldStored }, {});
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    const settings = await manager.initialize();
    expect(settings.learn.glossary).toBe(false);
    expect(settings.glossaries).toEqual([]);
    expect(writes).toEqual([]);

    await manager.update({ learn: { glossary: true } });
    expect(writes).toHaveLength(1);
    const syncWrite = writes.find((write) => write.area === "sync");
    expect(syncWrite).toBeTruthy();
    expect(syncWrite.payload.bteSettingsV2.learn.glossary).toBe(true);
  });

  it("serializes concurrent settings writes and skips unchanged payloads", async () => {
    const { chrome, stores, writes } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();
    writes.length = 0;

    let active = 0;
    let maxActive = 0;
    chrome.storage.sync.set = (payload, callback) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      setTimeout(() => {
        writes.push({ area: "sync", payload });
        Object.assign(stores.sync, payload);
        active -= 1;
        callback?.();
      }, 5);
    };

    await Promise.all([
      manager.update({ learn: { fitText: true } }),
      manager.update({ learn: { hoverTranslate: true } }),
    ]);
    expect(maxActive).toBe(1);
    expect(manager.getSettings().learn.fitText).toBe(true);
    expect(manager.getSettings().learn.hoverTranslate).toBe(true);
    expect(writes.filter((write) => write.area === "sync")).toHaveLength(2);

    writes.length = 0;
    await manager.update({ learn: { fitText: true } });
    expect(writes).toHaveLength(0);
  });

  it("ignores its own storage-change events and refreshes on external changes", async () => {
    const { chrome, stores } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();
    let refreshCalls = 0;
    let emitted = 0;
    const originalRefresh = manager.refresh.bind(manager);
    manager.refresh = async () => {
      refreshCalls += 1;
      return originalRefresh();
    };
    manager.onChange(() => {
      emitted += 1;
    });

    await manager.handleStorageChange(
      { bteSettingsV2: { newValue: stores.sync.bteSettingsV2 } },
      "sync"
    );
    expect(refreshCalls).toBe(0);
    expect(emitted).toBe(0);

    stores.sync.bteSettingsV2 = { ...stores.sync.bteSettingsV2, enabled: false };
    await manager.handleStorageChange(
      { bteSettingsV2: { newValue: stores.sync.bteSettingsV2 } },
      "sync"
    );
    expect(refreshCalls).toBe(1);
    expect(emitted).toBe(1);
    expect(manager.getSettings().enabled).toBe(false);
  });

  it("strips credentials for public settings responses without removing exclude selectors", async () => {
    const { chrome } = createChrome(
      {
        bteSettingsV2: {
          enabled: true,
          targetLanguage: "en",
          excludeSelectors: [".excluded"],
        },
      },
      { bteDeepLApiKey: "secret-key", bteBaiduSecret: "baidu-secret" }
    );
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();
    const publicSettings = manager.stripCredentialFields(manager.getSettings());
    expect(publicSettings.deepl.apiKey).toBeUndefined();
    expect(publicSettings.baidu.secret).toBeUndefined();
    expect(publicSettings.excludeSelectors).toEqual([".excluded"]);
    expect(manager.getSettings().deepl.apiKey).toBe("secret-key");
  });

  it("rewrites legacy sync credentials into local storage", async () => {
    const { chrome, stores, writes } = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        deepl: { apiKey: "legacy-key", endpointMode: "auto" },
      },
    });
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    const settings = await manager.initialize();
    expect(settings.deepl.apiKey).toBe("legacy-key");
    expect(stores.sync.bteSettingsV2.deepl?.apiKey).toBeUndefined();
    expect(stores.local.bteDeepLApiKey).toBe("legacy-key");
    expect(writes.some((write) => write.area === "sync")).toBe(true);
  });

  it("removes legacy HoYoverse glossary flags and normalizes glossary metadata", async () => {
    const legacyChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        learn: { genshinGlossary: true, hoyoverseGlossary: true },
        glossaries: [
          { id: "My-Glossary", name: "  My Glossary  ", targetLanguage: "en-US", enabled: true },
          { id: "my-glossary", name: "Duplicate", targetLanguage: "fr", enabled: false },
          { id: "bad id", name: "Bad", targetLanguage: "en", enabled: true },
          { id: "french", name: "French", targetLanguage: "fr", enabled: false },
        ],
      },
    });
    const LegacySettingsManager = loadSettingsManager(legacyChrome.chrome);
    const legacyManager = new LegacySettingsManager();
    const legacy = await legacyManager.initialize();
    expect(legacy.learn.glossary).toBe(false);
    expect(legacy.learn.genshinGlossary).toBeUndefined();
    expect(legacy.learn.hoyoverseGlossary).toBeUndefined();
    expect(legacy.glossaries).toEqual([
      { id: "my-glossary", name: "My Glossary", targetLanguage: "en", enabled: true },
      { id: "french", name: "French", targetLanguage: "fr", enabled: false },
    ]);
  });

  it("ignores prototype-polluting keys in settings patches", async () => {
    const { chrome } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();

    const malicious = JSON.parse(
      '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"pollutedConstructor":"yes"}},"prototype":{"pollutedPrototype":"yes"},"learn":{"__proto__":{"pollutedNested":"yes"},"fitText":true}}'
    );
    const settings = await manager.update(malicious);
    expect(settings.learn.fitText).toBe(true);
    expect(Object.prototype.polluted).toBeUndefined();
    expect(Object.prototype.pollutedConstructor).toBeUndefined();
    expect(Object.prototype.pollutedPrototype).toBeUndefined();
    expect(Object.prototype.pollutedNested).toBeUndefined();
    expect(({}).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(settings, "__proto__")).toBe(false);
  });

  it("uses the fresh service order with Azure disabled by default and Baidu Standard plan", async () => {
    const { chrome } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const settings = await new SettingsManager().initialize();
    expect(settings.serviceOrder).toEqual([
      "google", "microsoft", "yandex", "azure", "deepl", "baidu", "youdao", "papago",
    ]);
    expect(settings.enabledServices).toEqual(["google", "microsoft", "yandex"]);
    expect(settings.azure).toEqual({ apiKey: "", region: "" });
    expect(settings.microsoft).toBeUndefined();
    expect(settings.baidu.plan).toBe("standard");
    expect(settings.optimizeUsage).toBe(false);
  });

  it("migrates legacy Microsoft Azure credentials into the separate Azure service", async () => {
    const { chrome, stores } = createChrome(
      {
        bteSettingsV2: {
          enabled: true,
          targetLanguage: "en",
          engine: "microsoft",
          microsoft: { useAzure: true, region: "eastus" },
        },
      },
      { bteMicrosoftApiKey: "legacy-key", bteMicrosoftRegion: "eastus" }
    );
    const SettingsManager = loadSettingsManager(chrome);
    const settings = await new SettingsManager().initialize();
    expect(settings.microsoft).toBeUndefined();
    expect(settings.azure).toEqual({ apiKey: "legacy-key", region: "eastus" });
    expect(settings.enabledServices).toEqual(["azure", "microsoft", "google", "deepl"]);
    expect(settings.serviceOrder.slice(0, 4)).toEqual(["azure", "microsoft", "google", "deepl"]);
    expect(stores.local.bteMicrosoftApiKey).toBeUndefined();
    expect(stores.local.bteMicrosoftRegion).toBeUndefined();
    expect(stores.local.bteAzureApiKey).toBe("legacy-key");
    expect(stores.local.bteAzureRegion).toBe("eastus");
  });

  it("keeps legacy Microsoft credentials on Azure without enabling it when useAzure was false", async () => {
    const { chrome } = createChrome(
      {
        bteSettingsV2: {
          enabled: true,
          targetLanguage: "en",
          engine: "auto",
          microsoft: { useAzure: false, region: "westus" },
        },
      },
      { bteMicrosoftApiKey: "legacy-key" }
    );
    const SettingsManager = loadSettingsManager(chrome);
    const settings = await new SettingsManager().initialize();
    expect(settings.azure).toEqual({ apiKey: "legacy-key", region: "westus" });
    expect(settings.enabledServices).toEqual(["google", "microsoft", "yandex"]);
    expect(settings.enabledServices).not.toContain("azure");
  });

  it("normalizes Baidu plan values and preserves supported plans", async () => {
    const invalidChrome = createChrome({
      bteSettingsV2: { enabled: true, targetLanguage: "en", baidu: { plan: "bogus" } },
    });
    const InvalidSettingsManager = loadSettingsManager(invalidChrome.chrome);
    const invalid = await new InvalidSettingsManager().initialize();
    expect(invalid.baidu.plan).toBe("standard");

    const advancedChrome = createChrome({
      bteSettingsV2: { enabled: true, targetLanguage: "en", baidu: { plan: "advanced" } },
    });
    const AdvancedSettingsManager = loadSettingsManager(advancedChrome.chrome);
    const advanced = await new AdvancedSettingsManager().initialize();
    expect(advanced.baidu.plan).toBe("advanced");
  });

  it("drops legacy engine and DeepL fallback flags while migrating to ordered services", async () => {
    const { chrome } = createChrome(
      {
        bteSettingsV2: {
          enabled: true,
          targetLanguage: "en",
          engine: "deepl",
          deepl: { fallbackToGoogle: false },
        },
      },
      { bteDeepLApiKey: "test-key" }
    );
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    const migrated = await manager.initialize();
    expect(migrated.deepl.fallbackToGoogle).toBeUndefined();
    expect(migrated.deepl.fallbackToMicrosoft).toBeUndefined();
    expect(migrated.engine).toBeUndefined();
    expect(migrated.deepl.apiKey).toBe("test-key");
    expect(migrated.enabledServices).toEqual(["deepl", "google", "microsoft"]);
    expect(migrated.serviceOrder.slice(0, 3)).toEqual(["deepl", "google", "microsoft"]);

    const enabledChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        engine: "deepl",
        deepl: { fallbackToGoogle: true, fallbackToMicrosoft: true },
      },
    });
    const EnabledSettingsManager = loadSettingsManager(enabledChrome.chrome);
    const enabled = await new EnabledSettingsManager().initialize();
    expect(enabled.enabledServices).toEqual(["deepl", "google", "microsoft"]);
    expect(enabled.deepl.fallbackToGoogle).toBeUndefined();
    expect(enabled.deepl.fallbackToMicrosoft).toBeUndefined();
  });

  it("migrates each legacy engine to its old fallback chain order", async () => {
    const cases = [
      ["auto", ["google", "microsoft", "yandex"]],
      ["google", ["google", "microsoft", "deepl"]],
      ["microsoft", ["microsoft", "google", "deepl"]],
      ["yandex", ["yandex", "microsoft", "google", "deepl"]],
      ["deepl", ["deepl", "google", "microsoft"]],
      ["baidu", ["baidu", "youdao", "microsoft", "google"]],
      ["youdao", ["youdao", "baidu", "microsoft", "google"]],
      ["papago", ["papago", "microsoft", "google", "deepl"]],
    ];
    for (const [engine, expected] of cases) {
      const { chrome } = createChrome({
        bteSettingsV2: { enabled: true, targetLanguage: "en", engine },
      });
      const SettingsManager = loadSettingsManager(chrome);
      const settings = await new SettingsManager().initialize();
      expect(settings.enabledServices, engine).toEqual(expected);
      expect(settings.serviceOrder.slice(0, expected.length), engine).toEqual(expected);
      expect(settings.engine, engine).toBeUndefined();
    }
  });

  it("preserves an existing service order and strips removed fallback fields", async () => {
    const { chrome } = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        serviceOrder: ["papago", "google", "deepl", "microsoft", "baidu", "youdao", "yandex"],
        enabledServices: ["google", "papago"],
        deepl: { fallbackToGoogle: true, fallbackToMicrosoft: true, optimizeUsage: true },
        baidu: { fallback: true, optimizeUsage: true },
        youdao: { fallback: true },
        papago: { fallback: true, clientId: "id", clientSecret: "secret" },
      },
    });
    const SettingsManager = loadSettingsManager(chrome);
    const settings = await new SettingsManager().initialize();
    expect(settings.serviceOrder).toEqual([
      "papago", "google", "deepl", "microsoft", "baidu", "youdao", "yandex", "azure",
    ]);
    expect(settings.enabledServices).toEqual(["papago", "google"]);
    expect(settings.deepl.fallbackToGoogle).toBeUndefined();
    expect(settings.deepl.fallbackToMicrosoft).toBeUndefined();
    expect(settings.baidu.fallback).toBeUndefined();
    expect(settings.youdao.fallback).toBeUndefined();
    expect(settings.papago.fallback).toBeUndefined();
    expect(settings.optimizeUsage).toBe(true);
    expect(settings.deepl.optimizeUsage).toBeUndefined();
    expect(settings.baidu.optimizeUsage).toBeUndefined();
    expect(settings.youdao.optimizeUsage).toBeUndefined();
    expect(settings.papago.optimizeUsage).toBeUndefined();
    expect(settings.papago).toMatchObject({ clientId: "id", clientSecret: "secret" });
  });

  it("migrates per-service optimize usage to the shared option with new-schema precedence", async () => {
    const legacyChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        deepl: { optimizeUsage: false },
        baidu: { optimizeUsage: true },
        youdao: { optimizeUsage: false },
        papago: { optimizeUsage: false },
      },
    });
    const LegacySettingsManager = loadSettingsManager(legacyChrome.chrome);
    const legacy = await new LegacySettingsManager().initialize();
    expect(legacy.optimizeUsage).toBe(true);

    const sharedChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        optimizeUsage: false,
        deepl: { optimizeUsage: true },
      },
    });
    const SharedSettingsManager = loadSettingsManager(sharedChrome.chrome);
    const shared = await new SharedSettingsManager().initialize();
    expect(shared.optimizeUsage).toBe(false);
    expect(shared.deepl.optimizeUsage).toBeUndefined();

    const defaultChrome = createChrome({
      bteSettingsV2: { enabled: true, targetLanguage: "en", deepl: { apiKey: "k" } },
    });
    const DefaultSettingsManager = loadSettingsManager(defaultChrome.chrome);
    const defaults = await new DefaultSettingsManager().initialize();
    expect(defaults.optimizeUsage).toBe(false);
  });

  it("migrates legacy and previous cache defaults to 10MiB, 80K entries, and a one-year TTL", async () => {
    const { chrome, writes } = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        cache: {
          enabled: true,
          ttlMs: 7 * 24 * 60 * 60 * 1000,
          maxEntries: 2000,
          maxBytes: 4 * 1024 * 1024,
        },
      },
    });
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    const migrated = await manager.initialize();
    expect(migrated.cache).toMatchObject({
      enabled: true,
      ttlMs: 365 * 24 * 60 * 60 * 1000,
      maxEntries: 80000,
      maxBytes: 10 * 1024 * 1024,
    });
    const syncWrite = writes.find((write) => write.area === "sync");
    expect(syncWrite?.payload.bteSettingsV2.cache).toMatchObject({
      ttlMs: 365 * 24 * 60 * 60 * 1000,
      maxEntries: 80000,
      maxBytes: 10 * 1024 * 1024,
    });

    const previousChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        cache: {
          enabled: true,
          ttlMs: 365 * 24 * 60 * 60 * 1000,
          maxEntries: 10000,
          maxBytes: 10 * 1024 * 1024,
        },
      },
    });
    const PreviousSettingsManager = loadSettingsManager(previousChrome.chrome);
    const previousManager = new PreviousSettingsManager();
    const previous = await previousManager.initialize();
    expect(previous.cache.maxEntries).toBe(80000);

    const customChrome = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        cache: {
          enabled: true,
          ttlMs: 30 * 24 * 60 * 60 * 1000,
          maxEntries: 5000,
          maxBytes: 2 * 1024 * 1024,
        },
      },
    });
    const CustomSettingsManager = loadSettingsManager(customChrome.chrome);
    const customManager = new CustomSettingsManager();
    const custom = await customManager.initialize();
    expect(custom.cache).toMatchObject({
      ttlMs: 30 * 24 * 60 * 60 * 1000,
      maxEntries: 5000,
      maxBytes: 2 * 1024 * 1024,
    });
  });

  it("normalizes excludeSelectors by trimming, deduplicating, filtering invalid entries, and capping", async () => {
    const { chrome, stores } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();

    const settings = await manager.update({
      excludeSelectors: [" .foo ", "", ".foo", 42, ".bar", "x".repeat(501), ".baz"],
    });
    expect(settings.excludeSelectors).toEqual([".foo", ".bar", ".baz"]);
    expect(stores.local.bteExcludeSelectors).toEqual([".foo", ".bar", ".baz"]);
    expect(stores.sync.bteSettingsV2.excludeSelectors).toBeUndefined();

    const many = Array.from({ length: 60 }, (_, index) => `.item-${index}`);
    const capped = await manager.update({ excludeSelectors: many });
    expect(capped.excludeSelectors).toHaveLength(50);
    expect(capped.excludeSelectors[0]).toBe(".item-0");
    expect(capped.excludeSelectors[49]).toBe(".item-49");
  });

  it("migrates legacy sync excludeSelectors to local storage and removes them from sync", async () => {
    const { chrome, stores } = createChrome({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        excludeSelectors: [".legacy-selector"],
      },
    });
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    const settings = await manager.initialize();
    expect(settings.excludeSelectors).toEqual([".legacy-selector"]);
    expect(stores.local.bteExcludeSelectors).toEqual([".legacy-selector"]);
    expect(stores.sync.bteSettingsV2.excludeSelectors).toBeUndefined();
  });

  it("surfaces storage persistence failures", async () => {
    const { chrome } = createChrome();
    const SettingsManager = loadSettingsManager(chrome);
    const manager = new SettingsManager();
    await manager.initialize();
    chrome.storage.sync.set = (_payload, callback) => {
      chrome.runtime.lastError = { message: "QUOTA_BYTES_PER_ITEM quota exceeded" };
      callback?.();
      chrome.runtime.lastError = null;
    };
    await manager.update({ learn: { fitText: true } });
    expect(manager.lastPersistError).toContain("QUOTA_BYTES_PER_ITEM");
  });
});
