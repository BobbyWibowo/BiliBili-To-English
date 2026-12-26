if (typeof importScripts === "function" && typeof window === "undefined") {
  try {
    importScripts("translation/cacheStore.js", "translation/cacheService.js");
  } catch (_error) {
  }
}

const MAX_HEADER_COUNT = 16;
const MAX_HEADER_VALUE_LENGTH = 4096;
const MAX_FETCH_TIMEOUT_MS = 15000;

const BG_FETCH_RULES = [
  {
    host: "translate.googleapis.com",
    path: "/translate_a/single",
    methods: ["GET", "POST"],
    headers: ["content-type"],
    credentials: "omit",
  },
  {
    host: "api.deepl.com",
    path: "/v2/translate",
    methods: ["POST"],
    headers: ["authorization", "content-type"],
    credentials: "omit",
  },
  {
    host: "api-free.deepl.com",
    path: "/v2/translate",
    methods: ["POST"],
    headers: ["authorization", "content-type"],
    credentials: "omit",
  },
  {
    host: "edge.microsoft.com",
    path: "/translate/auth",
    methods: ["GET"],
    headers: [],
    credentials: "omit",
  },
  {
    host: "www.bing.com",
    path: "/translator",
    methods: ["GET"],
    headers: [],
    credentials: "omit",
  },
  {
    host: "www.bing.com",
    path: "/ttranslatev3",
    methods: ["POST"],
    headers: ["content-type"],
    credentials: "omit",
  },
  {
    host: "api.cognitive.microsofttranslator.com",
    path: "/translate",
    methods: ["POST"],
    headers: [
      "authorization",
      "content-type",
      "ocp-apim-subscription-key",
      "ocp-apim-subscription-region",
    ],
    credentials: "omit",
  },
  {
    host: "translate.yandex.net",
    path: "/api/v1/tr.json/translate",
    methods: ["POST"],
    headers: ["content-type"],
    credentials: "omit",
  },
  {
    host: "fanyi-api.baidu.com",
    path: "/api/trans/vip/translate",
    methods: ["POST"],
    headers: ["content-type"],
    credentials: "omit",
  },
  {
    host: "openapi.youdao.com",
    path: "/api",
    methods: ["POST"],
    headers: ["content-type"],
    credentials: "omit",
  },
  {
    host: "naveropenapi.apigw.ntruss.com",
    path: "/nmt/v1/translation",
    methods: ["POST"],
    headers: ["content-type", "x-ncp-apigw-api-key-id", "x-ncp-apigw-api-key"],
    credentials: "omit",
  },
  {
    host: "www.wikidata.org",
    path: "/w/api.php",
    methods: ["GET"],
    headers: [],
    credentials: "omit",
  },
  {
    host: "api.bilibili.com",
    paths: [
      "/x/player/pagelist",
      "/x/web-interface/view",
      "/x/player/v2",
      "/x/player/wbi/v2",
      "/x/v2/dm/view",
    ],
    methods: ["GET"],
    headers: [],
    credentials: "include",
    requireBilibiliSender: true,
  },
  {
    hostSuffix: ".hdslb.com",
    methods: ["GET"],
    headers: [],
    credentials: "omit",
  },
  {
    hostSuffix: ".bilivideo.com",
    methods: ["GET"],
    headers: [],
    credentials: "omit",
  },
];

function isSupportedPageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    const host = url.hostname.toLowerCase();
    return (
      host === "bilibili.com" ||
      host.endsWith(".bilibili.com") ||
      host === "biligame.com" ||
      host.endsWith(".biligame.com")
    );
  } catch (_error) {
    return false;
  }
}

function isSupportedContentSender(sender) {
  if (!sender) return false;
  if (isSupportedPageUrl(sender.url)) return true;
  const senderUrl = String(sender.url || "");
  return (!senderUrl || senderUrl.startsWith("about:")) && !!sender.tab && isSupportedPageUrl(sender.tab.url);
}

function isTrustedFetchSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (isSupportedContentSender(sender)) return true;
  let extensionBase = "";
  try {
    extensionBase = chrome.runtime.getURL ? chrome.runtime.getURL("") : "";
  } catch (_error) {
    extensionBase = "";
  }
  return !!(extensionBase && String(sender.url || "").startsWith(extensionBase));
}

function validateFetchHeaders(raw, allowedHeaders) {
  if (raw == null) return { value: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "Invalid headers" };
  const entries = Object.entries(raw);
  if (entries.length > MAX_HEADER_COUNT) return { error: "Too many headers" };
  const allowed = new Set(allowedHeaders);
  const value = {};
  for (const [name, headerValue] of entries) {
    const key = String(name).toLowerCase();
    if (!allowed.has(key)) return { error: "Blocked header" };
    if (typeof headerValue !== "string" && typeof headerValue !== "number") {
      return { error: "Invalid header value" };
    }
    const text = String(headerValue);
    if (text.length > MAX_HEADER_VALUE_LENGTH || /[\r\n]/.test(text)) {
      return { error: "Invalid header value" };
    }
    value[key] = text;
  }
  return { value };
}

function validateFetchRequest(payload, sender) {
  if (!payload || typeof payload !== "object") return { error: "Invalid payload" };
  const rawUrl = typeof payload.url === "string" ? payload.url.trim() : "";
  if (!rawUrl) return { error: "Missing URL" };
  let url;
  try {
    url = new URL(rawUrl);
  } catch (_error) {
    return { error: "Invalid URL" };
  }
  if (url.protocol !== "https:") return { error: "Only HTTPS requests are allowed" };
  if (url.username || url.password) return { error: "URL credentials are not allowed" };
  if (url.port) return { error: "Non-default ports are not allowed" };
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const rule = BG_FETCH_RULES.find((candidate) => {
    if (candidate.host && host !== candidate.host) return false;
    if (candidate.hostSuffix) {
      const bare = candidate.hostSuffix.slice(1);
      if (host !== bare && !host.endsWith(candidate.hostSuffix)) return false;
    }
    if (candidate.path && path !== candidate.path) return false;
    if (candidate.paths && !candidate.paths.includes(path)) return false;
    return true;
  });
  if (!rule) return { error: "Blocked URL" };
  const method = String(payload.method || "GET").toUpperCase();
  if (!rule.methods.includes(method)) return { error: "Blocked method" };
  if (rule.requireBilibiliSender && !isSupportedContentSender(sender)) {
    return { error: "Blocked sender" };
  }
  const headers = validateFetchHeaders(payload.headers, rule.headers);
  if (headers.error) return { error: headers.error };
  const body = payload.body == null ? undefined : payload.body;
  if (body !== undefined) {
    if (method === "GET" || method === "HEAD") return { error: "Body not allowed" };
    if (typeof body !== "string") return { error: "Invalid body" };
  }
  return {
    url,
    method,
    headers: headers.value,
    body,
    credentials: rule.credentials,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "bte:bgFetch" || !message.payload) {
    return false;
  }
  if (!isTrustedFetchSender(sender)) {
    sendResponse({ ok: false, status: 0, statusText: "Blocked", error: "Blocked sender" });
    return true;
  }
  const request = validateFetchRequest(message.payload, sender);
  if (request.error) {
    sendResponse({ ok: false, status: 0, statusText: "Blocked", error: request.error });
    return true;
  }

  // A hung request would otherwise keep the content script's callback (and the engine queue
  // behind it) waiting forever.
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timeoutMs = Math.min(
    MAX_FETCH_TIMEOUT_MS,
    Math.max(1000, Number(message.payload.timeoutMs) || MAX_FETCH_TIMEOUT_MS)
  );
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const init = {
    method: request.method,
    headers: request.headers,
    credentials: request.credentials,
    redirect: "manual",
  };
  if (request.body !== undefined) init.body = request.body;
  if (controller) init.signal = controller.signal;

  fetch(request.url.toString(), init)
    .then(async (response) => {
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        sendResponse({
          ok: false,
          status: response.status || 0,
          statusText: "Redirect blocked",
          error: "Redirect blocked",
        });
        return;
      }
      const text = await response.text();
      sendResponse({
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        text,
        retryAfter:
          response.headers && typeof response.headers.get === "function"
            ? response.headers.get("retry-after") || ""
            : "",
      });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        status: 0,
        statusText: "Network Error",
        error: String(error),
      });
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
    });

  return true;
});

const SETTINGS_KEY = "bteSettingsV2";
if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    if (command !== "toggle-translation") return;
    chrome.storage.sync.get([SETTINGS_KEY, "enabled"], (data) => {
      if (chrome.runtime.lastError) return;
      const stored = (data && data[SETTINGS_KEY]) || {};
      const current = typeof stored.enabled === "boolean" ? stored.enabled : data.enabled !== false;
      const next = { ...stored, enabled: !current };
      chrome.storage.sync.set({ [SETTINGS_KEY]: next, enabled: !current }, () => {
        void chrome.runtime.lastError;
      });
    });
  });
}

let cacheService = null;

function getCacheService() {
  const host = typeof window !== "undefined" ? window : globalThis;
  if (!cacheService && host.BTE && typeof host.BTE.CacheService === "function") {
    cacheService = new host.BTE.CacheService();
  }
  return cacheService;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string" || !message.type.startsWith("bte:cache")) {
    return false;
  }
  if (sender && sender.id && sender.id !== chrome.runtime.id) return false;
  const service = getCacheService();
  if (!service) return false;
  let work;
  switch (message.type) {
    case "bte:cacheGet":
      work = service.get(message.keys);
      break;
    case "bte:cachePut":
      work = service.put(message.entries);
      break;
    case "bte:cacheDropLanguages":
      work = service.dropLanguages(message.targetLanguage);
      break;
    case "bte:cacheClear":
      work = service.clear();
      break;
    case "bte:cacheStats":
      work = service.stats();
      break;
    case "bte:cacheCompact":
      work = service.compact();
      break;
    case "bte:cacheFlush":
      work = service.flush().then(() => ({ ok: true }));
      break;
    default:
      return false;
  }
  Promise.resolve(work)
    .then((result) => sendResponse(result || { ok: false }))
    .catch((error) => sendResponse({ ok: false, error: String(error) }));
  return true;
});

if (chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync" || !changes[SETTINGS_KEY] || !cacheService) return;
    const settings = changes[SETTINGS_KEY].newValue;
    cacheService.setCacheSettings(settings && settings.cache);
  });
}

// After an update, pages that were already open lost their connection to the extension:
// load the new version into them so they keep translating without a reload.
if (chrome.runtime.onInstalled && chrome.scripting && chrome.scripting.executeScript) {
  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason !== "update") return;
    const scripts = (chrome.runtime.getManifest().content_scripts || []).find((cs) => !cs.world || cs.world === "ISOLATED");
    if (!scripts) return;
    chrome.tabs.query({
      url: [
        "https://*.bilibili.com/*",
        "https://bilibili.com/*",
        "https://*.biligame.com/*",
        "https://biligame.com/*",
      ],
    }, (tabs) => {
      if (chrome.runtime.lastError || !tabs) return;
      tabs.forEach((tab) => {
        if (tab.discarded) return;
        chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: scripts.js }).catch(() => {});
      });
    });
  });
}
