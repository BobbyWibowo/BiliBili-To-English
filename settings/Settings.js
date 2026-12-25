(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const STORAGE_KEY = "bteSettingsV2";
  const LOCAL_DEEPL_KEY = "bteDeepLApiKey";
  const LOCAL_AZURE_KEY = "bteAzureApiKey";
  const LOCAL_AZURE_REGION = "bteAzureRegion";
  const LOCAL_MICROSOFT_KEY = "bteMicrosoftApiKey";
  const LOCAL_MICROSOFT_REGION = "bteMicrosoftRegion";
  const LOCAL_LEGACY_MICROSOFT_KEYS = [LOCAL_MICROSOFT_KEY, LOCAL_MICROSOFT_REGION];
  const LOCAL_BAIDU_APPID = "bteBaiduAppid";
  const LOCAL_BAIDU_SECRET = "bteBaiduSecret";
  const LOCAL_YOUDAO_APPKEY = "bteYoudaoAppKey";
  const LOCAL_YOUDAO_APPSECRET = "bteYoudaoAppSecret";
  const LOCAL_PAPAGO_CLIENTID = "btePapagoClientId";
  const LOCAL_PAPAGO_CLIENTSECRET = "btePapagoClientSecret";
  const LOCAL_EXCLUDE_SELECTORS_KEY = "bteExcludeSelectors";
  const LOCAL_GLOSSARIES_KEY = "bteGlossariesV1";
  const PERSISTENT_CACHE_KEY = "btePersistentCacheV2";
  const LOCAL_CREDENTIAL_KEYS = [
    LOCAL_DEEPL_KEY,
    LOCAL_AZURE_KEY,
    LOCAL_AZURE_REGION,
    LOCAL_BAIDU_APPID,
    LOCAL_BAIDU_SECRET,
    LOCAL_YOUDAO_APPKEY,
    LOCAL_YOUDAO_APPSECRET,
    LOCAL_PAPAGO_CLIENTID,
    LOCAL_PAPAGO_CLIENTSECRET,
  ];
  const LOCAL_STORAGE_KEYS = LOCAL_CREDENTIAL_KEYS.concat(LOCAL_EXCLUDE_SELECTORS_KEY);

  const MAX_EXCLUDE_SELECTORS = 50;
  const MAX_EXCLUDE_SELECTOR_LENGTH = 500;
  const UNSAFE_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const LEGACY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const LEGACY_CACHE_MAX_ENTRIES = 2000;
  const LEGACY_CACHE_MAX_BYTES = 4 * 1024 * 1024;
  const PREVIOUS_CACHE_MAX_ENTRIES = 10000;
  const SERVICE_IDS = ["google", "microsoft", "yandex", "azure", "deepl", "baidu", "youdao", "papago"];
  const DEFAULT_ENABLED_SERVICES = ["google", "microsoft", "yandex"];
  const LEGACY_ENGINE_CHAINS = {
    google: ["google", "microsoft", "deepl"],
    microsoft: ["microsoft", "google", "deepl"],
    yandex: ["yandex", "microsoft", "google", "deepl"],
    deepl: ["deepl", "google", "microsoft"],
    baidu: ["baidu", "youdao", "microsoft", "google"],
    youdao: ["youdao", "baidu", "microsoft", "google"],
    papago: ["papago", "microsoft", "google", "deepl"],
  };

  const DEFAULT_SETTINGS = {
    enabled: true,
    targetLanguage: "en",
    serviceOrder: SERVICE_IDS.slice(),
    enabledServices: DEFAULT_ENABLED_SERVICES.slice(),
    optimizeUsage: false,
    excludeSelectors: [],
    deepl: {
      apiKey: "",
      endpointMode: "auto",
    },
    azure: {
      apiKey: "",
      region: "",
    },
    baidu: {
      appid: "",
      secret: "",
      plan: "standard",
    },
    youdao: {
      appKey: "",
      appSecret: "",
    },
    papago: {
      clientId: "",
      clientSecret: "",
    },
    bilingual: {
      captions: "off",
      page: "off",
      comments: "off",
      dynamic: "off",
      danmaku: "off",
    },
    areas: {
      page: true,
      comments: true,
      dynamic: true,
      danmaku: true,
      captions: true,
      creatorPages: true,
    },
    cache: {
      enabled: true,
      ttlMs: 365 * 24 * 60 * 60 * 1000,
      maxEntries: 80000,
      maxBytes: 10 * 1024 * 1024,
    },
    learn: {
      blurCaption: false,
      hoverTranslate: false,
      fitText: false,
      properNouns: false,
      glossary: false,
    },
    glossaries: [],
    strictCreatorMode: false,
    darkMode: true,
  };

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function deepMerge(base, patch) {
    if (!patch || typeof patch !== "object") {
      return base;
    }
    const output = Array.isArray(base) ? base.slice() : { ...base };
    Object.keys(patch).forEach((key) => {
      if (UNSAFE_MERGE_KEYS.has(key)) return;
      const incoming = patch[key];
      const current = output[key];
      if (
        incoming &&
        typeof incoming === "object" &&
        !Array.isArray(incoming) &&
        current &&
        typeof current === "object" &&
        !Array.isArray(current)
      ) {
        output[key] = deepMerge(current, incoming);
      } else {
        output[key] = incoming;
      }
    });
    return output;
  }

  function normalizeMode(value) {
    const valid = new Set(["off", "stacked", "sideBySide"]);
    return valid.has(value) ? value : "off";
  }

  function normalizeEndpoint(value) {
    const valid = new Set(["auto", "free", "pro"]);
    return valid.has(value) ? value : "auto";
  }

  function normalizeServiceOrder(value) {
    const order = [];
    const seen = new Set();
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item !== "string" || !SERVICE_IDS.includes(item) || seen.has(item)) continue;
        seen.add(item);
        order.push(item);
      }
    }
    for (const id of SERVICE_IDS) {
      if (seen.has(id)) continue;
      seen.add(id);
      order.push(id);
    }
    return order;
  }

  function normalizeEnabledServices(value, serviceOrder) {
    const enabled = new Set();
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" && SERVICE_IDS.includes(item)) enabled.add(item);
      }
    }
    const ordered = serviceOrder.filter((id) => enabled.has(id));
    return ordered.length ? ordered : DEFAULT_ENABLED_SERVICES.slice();
  }

  function normalizeLanguage(value) {
    return typeof value === "string" && value.trim() ? value.trim() : "en";
  }

  const GLOSSARY_TARGET_LANGUAGES = ["en", "es", "fr", "id", "ja", "ko", "pt", "ru", "th", "vi"];
  const MAX_GLOSSARIES = 50;
  const MAX_GLOSSARY_ID_LENGTH = 80;
  const MAX_GLOSSARY_NAME_LENGTH = 120;

  function normalizeGlossaries(value) {
    if (!Array.isArray(value)) return [];
    const list = [];
    const seen = new Set();
    for (const item of value) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const id = typeof item.id === "string" ? item.id.trim().toLowerCase() : "";
      if (!id || id.length > MAX_GLOSSARY_ID_LENGTH || !/^[a-z0-9][a-z0-9._-]*$/.test(id) || seen.has(id)) continue;
      const name =
        typeof item.name === "string" && item.name.trim()
          ? item.name.trim().slice(0, MAX_GLOSSARY_NAME_LENGTH)
          : id;
      const targetLanguage = String(item.targetLanguage || "en")
        .trim()
        .toLowerCase()
        .split(/[-_]/)[0];
      seen.add(id);
      list.push({
        id,
        name,
        targetLanguage: GLOSSARY_TARGET_LANGUAGES.includes(targetLanguage) ? targetLanguage : "en",
        enabled: item.enabled !== false,
      });
      if (list.length >= MAX_GLOSSARIES) break;
    }
    return list;
  }

  function normalizeExcludeSelectors(value) {
    if (!Array.isArray(value)) return [];
    const selectors = [];
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== "string") continue;
      const selector = item.trim();
      if (!selector || selector.length > MAX_EXCLUDE_SELECTOR_LENGTH || seen.has(selector)) continue;
      seen.add(selector);
      selectors.push(selector);
      if (selectors.length >= MAX_EXCLUDE_SELECTORS) break;
    }
    return selectors;
  }

  function normalizeSettings(raw) {
    const merged = deepMerge(deepClone(DEFAULT_SETTINGS), raw || {});
    merged.enabled = merged.enabled !== false;
    merged.targetLanguage = normalizeLanguage(merged.targetLanguage);
    merged.serviceOrder = normalizeServiceOrder(merged.serviceOrder);
    merged.enabledServices = normalizeEnabledServices(merged.enabledServices, merged.serviceOrder);
    merged.optimizeUsage = merged.optimizeUsage === true;
    delete merged.engine;
    merged.excludeSelectors = normalizeExcludeSelectors(merged.excludeSelectors);
    merged.deepl = merged.deepl || {};
    merged.deepl.apiKey = typeof merged.deepl.apiKey === "string" ? merged.deepl.apiKey.trim() : "";
    merged.deepl.endpointMode = normalizeEndpoint(merged.deepl.endpointMode);
    delete merged.deepl.optimizeUsage;
    delete merged.deepl.fallbackToGoogle;
    delete merged.deepl.fallbackToMicrosoft;
    delete merged.microsoft;
    merged.azure = merged.azure || {};
    merged.azure.apiKey = typeof merged.azure.apiKey === "string" ? merged.azure.apiKey.trim() : "";
    merged.azure.region = typeof merged.azure.region === "string" ? merged.azure.region.trim() : "";
    merged.baidu = merged.baidu || {};
    merged.baidu.appid = typeof merged.baidu.appid === "string" ? merged.baidu.appid.trim() : "";
    merged.baidu.secret = typeof merged.baidu.secret === "string" ? merged.baidu.secret.trim() : "";
    merged.baidu.plan = ["standard", "advanced", "enterprise"].includes(merged.baidu.plan)
      ? merged.baidu.plan
      : "standard";
    delete merged.baidu.optimizeUsage;
    delete merged.baidu.fallback;
    merged.youdao = merged.youdao || {};
    merged.youdao.appKey = typeof merged.youdao.appKey === "string" ? merged.youdao.appKey.trim() : "";
    merged.youdao.appSecret = typeof merged.youdao.appSecret === "string" ? merged.youdao.appSecret.trim() : "";
    delete merged.youdao.optimizeUsage;
    delete merged.youdao.fallback;
    merged.papago = merged.papago || {};
    merged.papago.clientId = typeof merged.papago.clientId === "string" ? merged.papago.clientId.trim() : "";
    merged.papago.clientSecret = typeof merged.papago.clientSecret === "string" ? merged.papago.clientSecret.trim() : "";
    delete merged.papago.optimizeUsage;
    delete merged.papago.fallback;
    merged.bilingual = merged.bilingual || {};
    merged.bilingual.captions = normalizeMode(merged.bilingual.captions);
    merged.bilingual.page = normalizeMode(merged.bilingual.page);
    merged.bilingual.comments = normalizeMode(merged.bilingual.comments);
    merged.bilingual.dynamic = normalizeMode(merged.bilingual.dynamic);
    merged.bilingual.danmaku = normalizeMode(merged.bilingual.danmaku);
    merged.areas = merged.areas || {};
    merged.areas.page = merged.areas.page !== false;
    merged.areas.comments = merged.areas.comments !== false;
    merged.areas.dynamic = merged.areas.dynamic !== false;
    merged.areas.danmaku = !!merged.areas.danmaku;
    merged.areas.captions = merged.areas.captions !== false;
    merged.areas.creatorPages = !!merged.areas.creatorPages;
    merged.cache = merged.cache || {};
    merged.cache.enabled = merged.cache.enabled !== false;
    merged.cache.ttlMs = Number.isFinite(merged.cache.ttlMs) && merged.cache.ttlMs > 10_000 ? merged.cache.ttlMs : DEFAULT_SETTINGS.cache.ttlMs;
    merged.cache.maxEntries =
      Number.isFinite(merged.cache.maxEntries) && merged.cache.maxEntries >= 100
        ? Math.floor(merged.cache.maxEntries)
        : DEFAULT_SETTINGS.cache.maxEntries;
    merged.cache.maxBytes =
      Number.isFinite(merged.cache.maxBytes) && merged.cache.maxBytes >= 64 * 1024
        ? Math.floor(merged.cache.maxBytes)
        : DEFAULT_SETTINGS.cache.maxBytes;
    merged.strictCreatorMode = false;
    merged.learn = merged.learn || {};
    merged.learn.blurCaption = merged.learn.blurCaption === true;
    merged.learn.hoverTranslate = merged.learn.hoverTranslate === true;
    merged.learn.fitText = merged.learn.fitText === true;
    merged.learn.properNouns = merged.learn.properNouns === true;
    merged.learn.glossary = merged.learn.glossary === true;
    delete merged.learn.hoyoverseGlossary;
    delete merged.learn.genshinGlossary;
    merged.glossaries = normalizeGlossaries(merged.glossaries);
    merged.darkMode = merged.darkMode !== false;
    return merged;
  }

  function getStorage(area) {
    if (!globalThis.chrome || !globalThis.chrome.storage || !globalThis.chrome.storage[area]) {
      return null;
    }
    return globalThis.chrome.storage[area];
  }

  function storageGet(area, keys) {
    const storage = getStorage(area);
    if (!storage) return Promise.resolve({});
    return new Promise((resolve) => storage.get(keys, resolve));
  }

  function storageSet(area, payload) {
    const storage = getStorage(area);
    if (!storage) return Promise.resolve({ ok: true });
    return new Promise((resolve) => {
      try {
        storage.set(payload, () => {
          const err = globalThis.chrome.runtime && globalThis.chrome.runtime.lastError;
          if (err) {
            console.warn(`BTE settings: storage.${area}.set failed:`, err.message || err);
            resolve({ ok: false, error: String(err.message || err) });
            return;
          }
          resolve({ ok: true });
        });
      } catch (error) {
        console.warn(`BTE settings: storage.${area}.set failed:`, error);
        resolve({ ok: false, error: String(error) });
      }
    });
  }

  function sameStored(stored, next) {
    try {
      return JSON.stringify(stored) === JSON.stringify(next);
    } catch (_error) {
      return false;
    }
  }

  function storageRemove(area, keys) {
    const storage = getStorage(area);
    if (!storage) return Promise.resolve();
    return new Promise((resolve) => storage.remove(keys, resolve));
  }

  class SettingsManager {
    constructor() {
      this.settings = null;
      this.listeners = new Set();
      this.handleStorageChange = this.handleStorageChange.bind(this);
      this.initialized = false;
      this.storageListenerAttached = false;
      this.lastPersistError = null;
      this.storedSync = null;
      this.storedLocal = null;
      this.refreshSeq = 0;
      this.persistChain = Promise.resolve();
    }

    async initialize() {
      if (this.initialized && this.settings) {
        return this.getSettings();
      }
      const [syncData, localData] = await Promise.all([
        storageGet("sync", [STORAGE_KEY, "enabled", "selectedLanguage", "language", "darkMode"]),
        storageGet("local", LOCAL_STORAGE_KEYS.concat(LOCAL_LEGACY_MICROSOFT_KEYS)),
      ]);
      const migrated = this.migrate(syncData, localData);
      this.settings = normalizeSettings(migrated);
      let syncCurrent = syncData;
      if (syncData[STORAGE_KEY] && typeof syncData[STORAGE_KEY] === "object") {
        const storedNormalized = normalizeSettings(this.migrate(syncData, {}));
        const storedV2 = syncData[STORAGE_KEY];
        const storedCache = storedV2.cache;
        if (storedCache && typeof storedCache === "object") {
          const legacyCache = { ...storedNormalized.cache };
          let legacyCacheChanged = false;
          if (storedCache.ttlMs === LEGACY_CACHE_TTL_MS) {
            legacyCache.ttlMs = LEGACY_CACHE_TTL_MS;
            legacyCacheChanged = true;
          }
          if (
            storedCache.maxEntries === LEGACY_CACHE_MAX_ENTRIES ||
            storedCache.maxEntries === PREVIOUS_CACHE_MAX_ENTRIES
          ) {
            legacyCache.maxEntries = storedCache.maxEntries;
            legacyCacheChanged = true;
          }
          if (storedCache.maxBytes === LEGACY_CACHE_MAX_BYTES) {
            legacyCache.maxBytes = LEGACY_CACHE_MAX_BYTES;
            legacyCacheChanged = true;
          }
          if (legacyCacheChanged) storedNormalized.cache = legacyCache;
        }
        const storedSync = this.stripSyncFields(storedNormalized);
        if (Object.prototype.hasOwnProperty.call(storedV2, "excludeSelectors")) {
          storedSync.excludeSelectors = storedV2.excludeSelectors;
        }
        // Legacy sync credentials must force a sanitized rewrite even when all other
        // fields already match the normalized payload.
        const legacySyncCredentials = this.hasCredentialFields(storedV2);
        syncCurrent = {
          ...syncData,
          [STORAGE_KEY]: legacySyncCredentials ? storedV2 : storedSync,
          enabled: this.settings.enabled,
          selectedLanguage: this.settings.targetLanguage,
          language: this.settings.targetLanguage,
          darkMode: this.settings.darkMode,
        };
      }
      const localCurrent = {};
      LOCAL_STORAGE_KEYS.forEach((key) => {
        localCurrent[key] =
          localData[key] ?? (key === LOCAL_EXCLUDE_SELECTORS_KEY ? [] : "");
      });
      // Only written when something changed: sync storage has an hourly write quota.
      await this.persist(this.settings, { silent: true, current: { sync: syncCurrent, local: localCurrent } });
      if (LOCAL_LEGACY_MICROSOFT_KEYS.some((key) => localData && localData[key])) {
        await storageRemove("local", LOCAL_LEGACY_MICROSOFT_KEYS);
      }
      if (
        !this.storageListenerAttached &&
        globalThis.chrome &&
        globalThis.chrome.storage &&
        globalThis.chrome.storage.onChanged
      ) {
        globalThis.chrome.storage.onChanged.addListener(this.handleStorageChange);
        this.storageListenerAttached = true;
      }
      this.initialized = true;
      return this.getSettings();
    }

    destroy() {
      if (
        this.storageListenerAttached &&
        globalThis.chrome &&
        globalThis.chrome.storage &&
        globalThis.chrome.storage.onChanged
      ) {
        globalThis.chrome.storage.onChanged.removeListener(this.handleStorageChange);
        this.storageListenerAttached = false;
      }
    }

    getSettings() {
      return deepClone(this.settings || DEFAULT_SETTINGS);
    }

    onChange(callback) {
      if (typeof callback !== "function") return () => {};
      this.listeners.add(callback);
      return () => this.listeners.delete(callback);
    }

    async refresh() {
      const seq = ++this.refreshSeq;
      const [syncData, localData] = await Promise.all([
        storageGet("sync", [STORAGE_KEY, "enabled", "selectedLanguage", "language", "darkMode"]),
        storageGet("local", LOCAL_STORAGE_KEYS.concat(LOCAL_LEGACY_MICROSOFT_KEYS)),
      ]);
      if (seq !== this.refreshSeq) return this.getSettings();
      this.storedSync = { ...syncData };
      this.storedLocal = { ...localData };
      this.settings = normalizeSettings(this.migrate(syncData, localData));
      this.initialized = true;
      return this.getSettings();
    }

    async update(partial) {
      const current = this.settings || (await this.initialize());
      const merged = normalizeSettings(deepMerge(current, partial || {}));
      this.settings = merged;
      await this.persist(merged, { silent: true });
      this.emit(merged);
      return this.getSettings();
    }

    async setEnabled(enabled) {
      return this.update({ enabled: !!enabled });
    }

    async setTargetLanguage(targetLanguage) {
      return this.update({ targetLanguage });
    }

    async clearPersistentCache() {
      const runtime = globalThis.chrome && globalThis.chrome.runtime;
      if (runtime && typeof runtime.sendMessage === "function") {
        await new Promise((resolve) => {
          try {
            runtime.sendMessage({ type: "bte:cacheClear" }, () => {
              void runtime.lastError;
              resolve();
            });
          } catch (_error) {
            resolve();
          }
        });
        return;
      }
      if (ROOT.CacheStore) await ROOT.CacheStore.removeAll();
      else await storageRemove("local", [PERSISTENT_CACHE_KEY]);
    }

    migrate(syncData, localData) {
      const legacyLanguage = syncData.selectedLanguage || syncData.language || DEFAULT_SETTINGS.targetLanguage;
      const legacyEnabled = syncData.enabled !== false;
      const legacyDarkMode = syncData.darkMode !== false;
      const storedV2 = syncData[STORAGE_KEY] || {};
      const merged = deepMerge(DEFAULT_SETTINGS, storedV2);
      merged.enabled = typeof storedV2.enabled === "boolean" ? storedV2.enabled : legacyEnabled;
      merged.targetLanguage = storedV2.targetLanguage || legacyLanguage;
      merged.darkMode = typeof storedV2.darkMode === "boolean" ? storedV2.darkMode : legacyDarkMode;
      const hasServiceList =
        Array.isArray(storedV2.serviceOrder) || Array.isArray(storedV2.enabledServices);
      if (!hasServiceList && Object.keys(storedV2).length > 0) {
        const legacyEngine = typeof storedV2.engine === "string" ? storedV2.engine : "auto";
        const enabled = (LEGACY_ENGINE_CHAINS[legacyEngine] || DEFAULT_ENABLED_SERVICES).slice();
        merged.enabledServices = enabled;
        merged.serviceOrder = enabled.concat(SERVICE_IDS.filter((id) => !enabled.includes(id)));
      }
      if (storedV2 && typeof storedV2.optimizeUsage === "boolean") {
        merged.optimizeUsage = storedV2.optimizeUsage;
      } else if (
        storedV2 &&
        ["deepl", "baidu", "youdao", "papago"].some(
          (service) => storedV2[service] && storedV2[service].optimizeUsage === true
        )
      ) {
        merged.optimizeUsage = true;
      }
      delete merged.engine;
      const legacyMicrosoft = storedV2.microsoft && typeof storedV2.microsoft === "object" ? storedV2.microsoft : {};
      merged.azure = merged.azure || {};
      merged.azure.apiKey =
        (localData && localData[LOCAL_AZURE_KEY]) ||
        merged.azure.apiKey ||
        legacyMicrosoft.apiKey ||
        (localData && localData[LOCAL_MICROSOFT_KEY]) ||
        "";
      merged.azure.region =
        (localData && localData[LOCAL_AZURE_REGION]) ||
        merged.azure.region ||
        legacyMicrosoft.region ||
        (localData && localData[LOCAL_MICROSOFT_REGION]) ||
        "";
      delete merged.microsoft;
      if (legacyMicrosoft.useAzure === true && String(merged.azure.apiKey || "").trim()) {
        const order = Array.isArray(merged.serviceOrder) ? merged.serviceOrder.slice() : SERVICE_IDS.slice();
        const microsoftIndex = order.indexOf("microsoft");
        const azureIndex = order.indexOf("azure");
        if (microsoftIndex >= 0 && (azureIndex < 0 || azureIndex > microsoftIndex)) {
          if (azureIndex >= 0) order.splice(azureIndex, 1);
          const targetIndex = order.indexOf("microsoft");
          if (targetIndex >= 0) order.splice(targetIndex, 0, "azure");
          else order.unshift("azure");
        } else if (azureIndex < 0) {
          order.unshift("azure");
        }
        const enabled = Array.isArray(merged.enabledServices) ? merged.enabledServices.slice() : DEFAULT_ENABLED_SERVICES.slice();
        const enabledMicrosoftIndex = enabled.indexOf("microsoft");
        const enabledAzureIndex = enabled.indexOf("azure");
        if (enabledMicrosoftIndex >= 0 && (enabledAzureIndex < 0 || enabledAzureIndex > enabledMicrosoftIndex)) {
          if (enabledAzureIndex >= 0) enabled.splice(enabledAzureIndex, 1);
          const targetIndex = enabled.indexOf("microsoft");
          if (targetIndex >= 0) enabled.splice(targetIndex, 0, "azure");
          else enabled.unshift("azure");
        } else if (enabledAzureIndex < 0) {
          enabled.unshift("azure");
        }
        merged.serviceOrder = order;
        merged.enabledServices = enabled;
      }
      if (!Object.prototype.hasOwnProperty.call(storedV2, "areas") || !Object.prototype.hasOwnProperty.call(storedV2.areas, "creatorPages")) {
        merged.areas = merged.areas || {};
        merged.areas.creatorPages = true;
      }
      if (!Object.prototype.hasOwnProperty.call(storedV2, "strictCreatorMode")) {
        merged.strictCreatorMode = false;
      }
      const storedCache = storedV2 && storedV2.cache;
      if (storedCache && typeof storedCache === "object") {
        merged.cache = merged.cache || {};
        if (storedCache.ttlMs === LEGACY_CACHE_TTL_MS) {
          merged.cache.ttlMs = DEFAULT_SETTINGS.cache.ttlMs;
        }
        if (
          storedCache.maxEntries === LEGACY_CACHE_MAX_ENTRIES ||
          storedCache.maxEntries === PREVIOUS_CACHE_MAX_ENTRIES
        ) {
          merged.cache.maxEntries = DEFAULT_SETTINGS.cache.maxEntries;
        }
        if (storedCache.maxBytes === LEGACY_CACHE_MAX_BYTES) {
          merged.cache.maxBytes = DEFAULT_SETTINGS.cache.maxBytes;
        }
      }
      merged.deepl = merged.deepl || {};
      delete merged.deepl.fallbackToGoogle;
      delete merged.deepl.fallbackToMicrosoft;
      merged.deepl.apiKey = (localData && localData[LOCAL_DEEPL_KEY]) || merged.deepl.apiKey || "";
      merged.baidu = merged.baidu || {};
      merged.baidu.appid = (localData && localData[LOCAL_BAIDU_APPID]) || merged.baidu.appid || "";
      merged.baidu.secret = (localData && localData[LOCAL_BAIDU_SECRET]) || merged.baidu.secret || "";
      delete merged.baidu.fallback;
      merged.youdao = merged.youdao || {};
      merged.youdao.appKey = (localData && localData[LOCAL_YOUDAO_APPKEY]) || merged.youdao.appKey || "";
      merged.youdao.appSecret =
        (localData && localData[LOCAL_YOUDAO_APPSECRET]) || merged.youdao.appSecret || "";
      delete merged.youdao.fallback;
      merged.papago = merged.papago || {};
      merged.papago.clientId = (localData && localData[LOCAL_PAPAGO_CLIENTID]) || merged.papago.clientId || "";
      merged.papago.clientSecret =
        (localData && localData[LOCAL_PAPAGO_CLIENTSECRET]) || merged.papago.clientSecret || "";
      merged.learn = merged.learn || {};
      delete merged.learn.genshinGlossary;
      delete merged.learn.hoyoverseGlossary;
      if (
        localData &&
        Object.prototype.hasOwnProperty.call(localData, LOCAL_EXCLUDE_SELECTORS_KEY)
      ) {
        merged.excludeSelectors = localData[LOCAL_EXCLUDE_SELECTORS_KEY];
      } else if (storedV2 && Object.prototype.hasOwnProperty.call(storedV2, "excludeSelectors")) {
        merged.excludeSelectors = storedV2.excludeSelectors;
      }
      return merged;
    }

    stripCredentialFields(settings) {
      const safe = deepClone(settings);
      if (safe.deepl) delete safe.deepl.apiKey;
      if (safe.azure) {
        delete safe.azure.apiKey;
        delete safe.azure.region;
      }
      if (safe.baidu) {
        delete safe.baidu.appid;
        delete safe.baidu.secret;
      }
      if (safe.youdao) {
        delete safe.youdao.appKey;
        delete safe.youdao.appSecret;
      }
      if (safe.papago) {
        delete safe.papago.clientId;
        delete safe.papago.clientSecret;
      }
      return safe;
    }

    hasCredentialFields(settings) {
      if (!settings || typeof settings !== "object") return false;
      const fields = [
        ["deepl", "apiKey"],
        ["azure", "apiKey"],
        ["azure", "region"],
        ["microsoft", "apiKey"],
        ["microsoft", "region"],
        ["microsoft", "useAzure"],
        ["baidu", "appid"],
        ["baidu", "secret"],
        ["youdao", "appKey"],
        ["youdao", "appSecret"],
        ["papago", "clientId"],
        ["papago", "clientSecret"],
      ];
      return fields.some(
        ([group, key]) =>
          settings[group] &&
          typeof settings[group] === "object" &&
          Object.prototype.hasOwnProperty.call(settings[group], key)
      );
    }

    stripSyncFields(settings) {
      const safe = this.stripCredentialFields(settings);
      delete safe.excludeSelectors;
      return safe;
    }

    persist(settings, options) {
      const run = async () => {
        const safe = this.stripSyncFields(settings);
      const deeplKey = settings.deepl?.apiKey || "";
      const azureKey = settings.azure?.apiKey || "";
      const azureRegion = settings.azure?.region || "";
      const baiduAppid = settings.baidu?.appid || "";
      const baiduSecret = settings.baidu?.secret || "";
      const youdaoAppKey = settings.youdao?.appKey || "";
      const youdaoAppSecret = settings.youdao?.appSecret || "";
      const papagoClientId = settings.papago?.clientId || "";
      const papagoClientSecret = settings.papago?.clientSecret || "";
      const syncPayload = {
        [STORAGE_KEY]: safe,
        enabled: safe.enabled,
        selectedLanguage: safe.targetLanguage,
        language: safe.targetLanguage,
        darkMode: safe.darkMode,
      };
      const localPayload = {
        [LOCAL_DEEPL_KEY]: deeplKey,
        [LOCAL_AZURE_KEY]: azureKey,
        [LOCAL_AZURE_REGION]: azureRegion,
        [LOCAL_BAIDU_APPID]: baiduAppid,
        [LOCAL_BAIDU_SECRET]: baiduSecret,
        [LOCAL_YOUDAO_APPKEY]: youdaoAppKey,
        [LOCAL_YOUDAO_APPSECRET]: youdaoAppSecret,
        [LOCAL_PAPAGO_CLIENTID]: papagoClientId,
        [LOCAL_PAPAGO_CLIENTSECRET]: papagoClientSecret,
        [LOCAL_EXCLUDE_SELECTORS_KEY]: Array.isArray(settings.excludeSelectors)
          ? settings.excludeSelectors
          : [],
      };
      const current = options && options.current
        ? options.current
        : { sync: this.storedSync, local: this.storedLocal };
      const unchanged = (stored, payload) =>
        !!stored && Object.keys(payload).every((key) => sameStored(stored[key], payload[key]));
      const writes = [];
      if (!current || !current.sync || !unchanged(current.sync, syncPayload)) {
        writes.push({ area: "sync", promise: storageSet("sync", syncPayload) });
      }
      if (!current || !current.local || !unchanged(current.local, localPayload)) {
        writes.push({ area: "local", promise: storageSet("local", localPayload) });
      }
      const results = await Promise.all(writes.map((write) => write.promise));
      const failedAreas = new Set();
      let firstError = null;
      results.forEach((result, index) => {
        if (result && result.ok === false) {
          failedAreas.add(writes[index].area);
          if (!firstError) firstError = result.error || "Storage write failed";
        }
      });
      if (!failedAreas.has("sync")) {
        this.storedSync = { ...(current && current.sync ? current.sync : {}), ...syncPayload };
      }
      if (!failedAreas.has("local")) {
        this.storedLocal = { ...(current && current.local ? current.local : {}), ...localPayload };
      }
      this.lastPersistError = firstError;
      if (firstError) console.warn("BTE settings: persistence failed:", firstError);
      if (!options || !options.silent) {
        this.emit(settings);
      }
      };
      const task = this.persistChain.then(run, run);
      this.persistChain = task.then(() => undefined, () => undefined);
      return task;
    }

    async handleStorageChange(changes, areaName) {
      const syncChanged =
        areaName === "sync" &&
        (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY) ||
          Object.prototype.hasOwnProperty.call(changes, "enabled") ||
          Object.prototype.hasOwnProperty.call(changes, "selectedLanguage") ||
          Object.prototype.hasOwnProperty.call(changes, "language"));
      const localChanged =
        areaName === "local" &&
        (LOCAL_STORAGE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(changes, key)) ||
          Object.prototype.hasOwnProperty.call(changes, LOCAL_GLOSSARIES_KEY));
      if (!syncChanged && !localChanged) return;
      const stored = areaName === "sync" ? this.storedSync : this.storedLocal;
      const ownWrite =
        !!stored &&
        Object.keys(changes).every((key) => sameStored(changes[key]?.newValue, stored[key]));
      if (ownWrite) return;
      const requestId = this.refreshSeq + 1;
      const latest = await this.refresh();
      if (this.refreshSeq !== requestId) return;
      this.emit(latest);
    }

    emit(settings) {
      const snapshot = deepClone(settings);
      this.listeners.forEach((listener) => {
        try {
          listener(snapshot);
        } catch (error) {
          console.error("BTE settings listener error:", error);
        }
      });
    }
  }

  ROOT.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  ROOT.BTE_KEYS = {
    STORAGE_KEY,
    LOCAL_DEEPL_KEY,
    LOCAL_MICROSOFT_KEY,
    LOCAL_MICROSOFT_REGION,
    LOCAL_BAIDU_APPID,
    LOCAL_BAIDU_SECRET,
    LOCAL_YOUDAO_APPKEY,
    LOCAL_YOUDAO_APPSECRET,
    LOCAL_PAPAGO_CLIENTID,
    LOCAL_PAPAGO_CLIENTSECRET,
    LOCAL_EXCLUDE_SELECTORS_KEY,
    LOCAL_GLOSSARIES_KEY,
    PERSISTENT_CACHE_KEY,
  };
  ROOT.SettingsManager = SettingsManager;
})();
