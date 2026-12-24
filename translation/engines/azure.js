(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const API_URL = "https://api.cognitive.microsofttranslator.com/translate";
  const API_VERSION = "3.0";
  const MAX_ITEMS_PER_REQUEST = 1000;
  // Official limit is 50,000 characters across all elements; keep a safety margin.
  const MAX_CHARS_PER_REQUEST = 45000;

  function parseJsonSafe(text) {
    try {
      return text ? JSON.parse(text) : null;
    } catch (_error) {
      return null;
    }
  }

  function runtimeMessage(payload) {
    const alive = ROOT.isExtensionAlive ? ROOT.isExtensionAlive() : !!(chrome && chrome.runtime && chrome.runtime.id);
    if (!alive || !chrome.runtime.sendMessage) {
      return Promise.reject(new Error("runtime unavailable"));
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message || "runtime message failed"));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  class AzureEngine {
    constructor() {
      this.name = "azure";
      this.maxItemsPerRequest = MAX_ITEMS_PER_REQUEST;
      this.maxCharsPerRequest = MAX_CHARS_PER_REQUEST;
      this.baseIntervalMs = 120;
      this.minIntervalMs = 120;
      this.maxIntervalMs = 5000;
      this.baseMaxConcurrent = 4;
      this.groupConcurrency = 2;
      this.consecutiveFailures = 0;
      this.retryAfterUntil = 0;
      this.lastRequestAt = 0;
      this.lastError = null;
      this.reportsErrors = true;
    }

    noteRateLimited(retryAfterMs) {
      (ROOT.RateGovernor || {}).rateLimited?.(this, retryAfterMs);
    }

    noteSuccess() {
      (ROOT.RateGovernor || {}).success?.(this);
    }

    schedule(task, priority) {
      return ROOT.RateGovernor.schedule(this, task, priority);
    }

    batchLimits() {
      return { maxItems: this.maxItemsPerRequest, maxChars: this.maxCharsPerRequest };
    }

    measureBatchUnit(text) {
      return String(text || "").length;
    }

    buildGroups(texts) {
      return ROOT.buildTextGroups(texts, this.batchLimits(), (text) => this.measureBatchUnit(text));
    }

    async request(url, init) {
      const payload = {
        type: "bte:bgFetch",
        payload: {
          url,
          method: init?.method || "GET",
          headers: init?.headers || {},
          body: init?.body,
          credentials: init?.credentials || "omit",
        },
      };
      try {
        const bg = await runtimeMessage(payload);
        if (!bg) throw new Error("empty background response");
        return {
          ok: !!bg.ok,
          status: Number(bg.status || 0),
          statusText: String(bg.statusText || ""),
          text: String(bg.text || ""),
          retryAfter: String(bg.retryAfter || ""),
        };
      } catch (_error) {
        const response = await fetch(url, init);
        const text = await response.text();
        return {
          ok: response.ok,
          status: response.status,
          statusText: response.statusText,
          text,
          retryAfter: (response.headers && response.headers.get && response.headers.get("retry-after")) || "",
        };
      }
    }

    toAzureLang(lang, fallback) {
      const raw = String(lang || "").trim();
      if (!raw || raw === "auto" || raw === "auto-detect") return fallback;
      if (/^zh/i.test(raw)) {
        return /^zh[-_](tw|hk|mo|hant)/i.test(raw) ? "zh-Hant" : "zh-Hans";
      }
      return raw;
    }

    buildUrl(targetLanguage, sourceLanguage) {
      const query = new URLSearchParams();
      query.set("api-version", API_VERSION);
      query.append("to", this.toAzureLang(targetLanguage, "en"));
      const from = this.toAzureLang(sourceLanguage, "");
      if (from) query.set("from", from);
      return `${API_URL}?${query.toString()}`;
    }

    sanitizeOutput(value, input) {
      if (typeof value !== "string") return null;
      const out = value.trim();
      if (!out || out === String(input || "").trim()) return null;
      return out;
    }

    async translateGroup(texts, ctx) {
      const headers = {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": ctx.key,
      };
      if (ctx.region) headers["Ocp-Apim-Subscription-Region"] = ctx.region;
      const body = JSON.stringify(texts.map((text) => ({ text })));
      const response = await this.schedule(
        () =>
          this.request(ctx.url, {
            method: "POST",
            headers,
            body,
            credentials: "omit",
          }),
        ctx.priority
      );
      const payload = parseJsonSafe(response.text);
      if (!response.ok) {
        const code = response.status;
        const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(response.retryAfter) : 0;
        if (code === 429 || code === 500 || code === 503) {
          this.noteRateLimited(retryAfterMs);
        }
        const reason = payload?.error?.message || response.statusText || "request failed";
        this.lastError = `${code}:${reason}`;
        throw Object.assign(new Error(`Azure Translator request failed (${code}): ${reason}`), {
          status: code,
          reason: code === 429 ? "rate-limited" : code === 401 || code === 403 ? "auth" : "unavailable",
          retryAfter: response.retryAfter || "",
          payload,
        });
      }
      if (!Array.isArray(payload)) {
        this.lastError = "unexpected-response";
        throw Object.assign(new Error("Azure Translator returned no translations"), { status: 502 });
      }
      if (payload.length !== texts.length) {
        this.lastError = "malformed-response";
        throw Object.assign(new Error("Azure Translator returned mismatched translations"), {
          status: 502,
          reason: "malformed-response",
        });
      }
      this.noteSuccess();
      this.lastError = null;
      return payload.map((row, index) => this.sanitizeOutput(row?.translations?.[0]?.text, texts[index]));
    }

    async translate(texts, options) {
      if (!Array.isArray(texts) || texts.length === 0) return [];
      const key = String(options?.azureApiKey || "").trim();
      if (!key) {
        this.lastError = "missing-key";
        return new Array(texts.length).fill(null);
      }
      const region = String(options?.azureRegion || "").trim();
      const ctx = {
        key,
        region,
        url: this.buildUrl(options?.targetLanguage, options?.sourceLanguage),
        priority: options?.priority,
      };
      const safeTexts = texts.map((text) => String(text || ""));
      const groups = this.buildGroups(safeTexts);
      const runGroup = (group) => this.translateGroup(group, ctx);
      return ROOT.runEngineGroups(
        groups,
        (group) => ROOT.runGroupWithSizeSplit(group, runGroup),
        this.groupConcurrency || 1
      );
    }
  }

  ROOT.AzureEngine = AzureEngine;
})();
