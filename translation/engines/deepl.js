(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const MAX_FORM_BODY_BYTES = 128 * 1024;
  const FORM_SAFETY_MARGIN_BYTES = 1024;
  const QUOTA_COOLDOWN_MS = 60 * 60 * 1000;

  function formEncodedBytes(text) {
    try {
      return new URLSearchParams({ t: String(text || "") }).toString().length - 2;
    } catch (_error) {
      return String(text || "").length * 9;
    }
  }

  class DeepLEngine {
    constructor() {
      this.name = "deepl";
      this.baseIntervalMs = 350;
      this.minIntervalMs = 350;
      this.maxIntervalMs = 6000;
      // Docs allow parallel requests; keep 4 total so one slot can stay reserved for
      // high-priority captions while non-caption batches still run up to 3 in flight.
      this.baseMaxConcurrent = 4;
      this.groupConcurrency = 2;
      this.consecutiveFailures = 0;
      this.retryAfterUntil = 0;
      this.maxItemsPerRequest = 50;
      this.maxCharsPerRequest = MAX_FORM_BODY_BYTES - FORM_SAFETY_MARGIN_BYTES;
      this.lastRequestAt = 0;
      this.lastError = null;
      this.quotaCooldownUntil = 0;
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

    async request(url, init) {
      const alive = ROOT.isExtensionAlive ? ROOT.isExtensionAlive() : true;
      if (alive && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        try {
          const bg = await new Promise((resolve, reject) => {
            try {
              chrome.runtime.sendMessage(
                {
                  type: "bte:bgFetch",
                  payload: {
                    url,
                    method: init?.method || "GET",
                    headers: init?.headers || {},
                    body: init?.body,
                    credentials: "omit",
                  },
                },
                (response) => {
                  const err = chrome.runtime.lastError;
                  if (err) { reject(new Error(err.message || "runtime error")); return; }
                  resolve(response);
                }
              );
            } catch (error) {
              reject(error);
            }
          });
          if (bg) {
            return {
              ok: !!bg.ok,
              status: Number(bg.status || 0),
              statusText: String(bg.statusText || ""),
              text: String(bg.text || ""),
              retryAfter: String(bg.retryAfter || ""),
            };
          }
        } catch (_error) {
        }
      }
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

    resolveEndpoint(mode, key) {
      if (mode === "free") {
        return "https://api-free.deepl.com/v2/translate";
      }
      if (mode === "pro") {
        return "https://api.deepl.com/v2/translate";
      }
      return /:fx$/i.test(key) ? "https://api-free.deepl.com/v2/translate" : "https://api.deepl.com/v2/translate";
    }

    toDeepLLang(lang) {
      if (!lang) return "EN";
      const lower = lang.toLowerCase();
      const map = {
        en: "EN",
        fr: "FR",
        ja: "JA",
        ru: "RU",
        de: "DE",
        es: "ES",
        it: "IT",
        pt: "PT-PT",
        "pt-br": "PT-BR",
        nl: "NL",
        pl: "PL",
        tr: "TR",
        uk: "UK",
        zh: "ZH",
      };
      return map[lower] || lower.replace(/_/g, "-").toUpperCase();
    }

    batchLimits() {
      return {
        maxItems: this.maxItemsPerRequest,
        maxChars: MAX_FORM_BODY_BYTES - FORM_SAFETY_MARGIN_BYTES,
      };
    }

    measureBatchUnit(text) {
      return 6 + formEncodedBytes(text);
    }

    buildGroups(texts) {
      return ROOT.buildTextGroups(texts, this.batchLimits(), (text) => this.measureBatchUnit(text));
    }

    async translate(texts, options) {
      if (!Array.isArray(texts) || texts.length === 0) {
        return [];
      }
      const key = options?.deeplApiKey ? String(options.deeplApiKey).trim() : "";
      if (!key) {
        this.lastError = "missing-key";
        return new Array(texts.length).fill(null);
      }
      if (Date.now() < this.quotaCooldownUntil) {
        throw Object.assign(new Error("DeepL quota exhausted"), { status: 456, reason: "quota-exceeded" });
      }
      this.lastError = null;
      const endpointMode = options?.endpointMode || "auto";
      const endpoint = this.resolveEndpoint(endpointMode, key);
      const targetLang = this.toDeepLLang(options?.targetLanguage || "en");
      // DeepL source languages never carry a region ("ZH", not "ZH-CN"), unlike some targets.
      const sourceLang = options?.sourceLanguage && options.sourceLanguage !== "auto"
        ? String(options.sourceLanguage).split(/[-_]/)[0].toUpperCase()
        : null;
      const priority = options?.priority;
      const groups = this.buildGroups(texts);
      const context = { endpoint, key, targetLang, sourceLang };
      const runGroup = (group) => this.schedule(() => this.translateGroup(group, context), priority);
      return ROOT.runEngineGroups(
        groups,
        (group) => ROOT.runGroupWithSizeSplit(group, runGroup),
        this.groupConcurrency || 1
      );
    }

    async translateGroup(texts, context) {
      const body = new URLSearchParams();
      texts.forEach((text) => body.append("text", text));
      body.append("target_lang", context.targetLang);
      if (context.sourceLang) {
        body.append("source_lang", context.sourceLang);
      }
      try {
        const response = await this.request(context.endpoint, {
          method: "POST",
          headers: {
            Authorization: `DeepL-Auth-Key ${context.key}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: body.toString(),
        });
        let data = {};
        try {
          data = response.text ? JSON.parse(response.text) : {};
        } catch (_error) {
          data = {};
        }
        if (!response.ok) {
          const status = Number(response.status) || 0;
          const message = data?.message || `DeepL request failed (${status})`;
          this.lastError = message;
          const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(response.retryAfter) : 0;
          if (status === 429 || status === 529 || status === 500 || status === 503) {
            this.noteRateLimited(retryAfterMs);
          } else if (status === 456) {
            this.quotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
          }
          if (!ROOT.isExtensionAlive || ROOT.isExtensionAlive()) {
            console.warn("BTE DeepL error:", message);
          }
          throw Object.assign(new Error(message), {
            status: status || undefined,
            reason: status === 429 || status === 529 ? "rate-limited" : status === 456 ? "quota-exceeded" : undefined,
            retryAfter: response.retryAfter || "",
          });
        }
        if (!Array.isArray(data?.translations)) {
          throw Object.assign(new Error("DeepL returned no translations"), { status: 502 });
        }
        if (data.translations.length !== texts.length) {
          throw Object.assign(new Error("DeepL returned mismatched translations"), {
            status: 502,
            reason: "malformed-response",
          });
        }
        this.noteSuccess();
        this.lastError = null;
        const translations = data.translations;
        return texts.map((input, index) => {
          const output = translations[index]?.text;
          const trimmed = typeof output === "string" ? output.trim() : "";
          return trimmed && trimmed !== input ? trimmed : null;
        });
      } catch (error) {
        this.lastError = String(error && error.message ? error.message : error);
        if (!ROOT.isExtensionAlive || ROOT.isExtensionAlive()) {
          console.warn("BTE DeepL translate failed:", error);
        }
        throw error;
      }
    }
  }

  ROOT.DeepLEngine = DeepLEngine;
})();
