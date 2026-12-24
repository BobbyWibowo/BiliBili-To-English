(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const EDGE_AUTH_URL = "https://edge.microsoft.com/translate/auth";
  const API_URL = "https://api.cognitive.microsofttranslator.com/translate";
  const API_VERSION = "3.0";
  const BING_HOME = "https://www.bing.com/translator";
  const BING_TOKEN_TTL_MS = 8 * 60 * 1000;
  const BING_THROTTLE_BASE_MS = 60 * 1000;
  const BING_THROTTLE_MAX_MS = 15 * 60 * 1000;
  // Tokens are shared between tabs for their lifetime.
  const SHARED_TOKENS_KEY = "bteMicrosoftTokensV1";

  function readSharedTokens() {
    const area = globalThis.chrome && chrome.storage && chrome.storage.local;
    if (!area) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        area.get([SHARED_TOKENS_KEY], (data) => resolve((data && data[SHARED_TOKENS_KEY]) || null));
      } catch (_error) {
        resolve(null);
      }
    });
  }

  function writeSharedTokens(patch) {
    const area = globalThis.chrome && chrome.storage && chrome.storage.local;
    if (!area) return;
    readSharedTokens().then((current) => {
      try {
        area.set({ [SHARED_TOKENS_KEY]: { ...(current || {}), ...patch } }, () => void chrome.runtime.lastError);
      } catch (_error) {
      }
    });
  }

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

  function decodeJwtExpiry(token) {
    try {
      const parts = String(token || "").split(".");
      if (parts.length < 2) return Date.now() + 8 * 60 * 1000;
      const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const normalized = payload + "=".repeat((4 - (payload.length % 4)) % 4);
      const decoded = atob(normalized);
      const json = JSON.parse(decoded);
      if (json && Number.isFinite(json.exp)) {
        return json.exp * 1000;
      }
    } catch (_error) {
    }
    return Date.now() + 8 * 60 * 1000;
  }

  function isArrayLikeTextList(texts) {
    return Array.isArray(texts) && texts.length > 0;
  }

  class MicrosoftEngine {
    constructor() {
      this.name = "microsoft";
      this.maxItemsPerRequest = 20;
      this.maxCharsPerRequest = 4500;
      this.baseIntervalMs = 120;
      this.minIntervalMs = 120;
      this.maxIntervalMs = 2000;
      this.consecutiveFailures = 0;
      this.baseMaxConcurrent = 4;
      this.groupConcurrency = 2;
      this.lastRequestAt = 0;
      this.authToken = "";
      this.authExpiresAt = 0;
      this.authPromise = null;
      this.authFailedUntil = 0;
      this.authBaseCooldownMs = 2 * 60 * 1000;
      this.authMaxCooldownMs = 30 * 60 * 1000;
      this.authCooldownMs = this.authBaseCooldownMs;
      this.authFailStreak = 0;
      this.bing = { ig: "", iid: "", token: "", key: "", host: "https://www.bing.com/", at: 0, count: 0 };
      this.bingPromise = null;
      this.bingCooldownUntil = 0;
      this.bingThrottleStreak = 0;
      this.bingThrottleBaseMs = BING_THROTTLE_BASE_MS;
      this.bingThrottleMaxMs = BING_THROTTLE_MAX_MS;
      this.bingProbeInFlight = false;
      this.lastError = null;
    }

    async ensureBingTokens(force, priority) {
      if (!force && this.bing.ig && this.bing.token && Date.now() - this.bing.at < BING_TOKEN_TTL_MS) {
        return this.bing;
      }
      if (this.bingPromise) return this.bingPromise;
      this.bingPromise = (async () => {
        if (!force) {
          const shared = await readSharedTokens();
          const bing = shared && shared.bing;
          if (bing && bing.ig && bing.token && Date.now() - (bing.at || 0) < BING_TOKEN_TTL_MS) {
            this.bing = { ...bing, count: 0 };
            return this.bing;
          }
        }
        const res = await this.requestScheduled(BING_HOME, { method: "GET", credentials: "omit" }, priority);
        const html = String(res.text || "");
        const ig = (html.match(/IG:"([A-Za-z0-9]+)"/) || [])[1] || "";
        const abuse = html.match(/params_AbusePreventionHelper\s*=\s*\[([0-9]+),\s*"([^"]+)"/);
        const iid = (html.match(/data-iid="([^"]+)"/) || [])[1] || "translator.5023";
        if (!ig || !abuse) {
          throw Object.assign(new Error("Bing translator tokens unavailable"), { status: res.status || 0 });
        }
        this.bing = { ig, iid, key: abuse[1], token: abuse[2], host: "https://www.bing.com/", at: Date.now(), count: 0 };
        writeSharedTokens({ bing: { ig, iid, key: abuse[1], token: abuse[2], host: this.bing.host, at: this.bing.at } });
        return this.bing;
      })().finally(() => {
        this.bingPromise = null;
      });
      return this.bingPromise;
    }

    async translateWithBingWeb(texts, options, priority) {
      const target = this.normalizeTarget(options?.targetLanguage);
      const rawSource = String(options?.sourceLanguage || "").trim();
      const from = !rawSource || rawSource === "auto" || rawSource === "auto-detect"
        ? "zh-Hans"
        : (rawSource.toLowerCase().startsWith("zh") ? "zh-Hans" : rawSource);
      await this.ensureBingTokens(false, priority);

      // Built per attempt, so a retry after 205 (expired) uses the new token.
      const buildBody = (value) =>
        `&fromLang=${encodeURIComponent(from)}&to=${encodeURIComponent(target)}` +
        `&text=${encodeURIComponent(value)}` +
        `&token=${encodeURIComponent(this.bing.token)}&key=${encodeURIComponent(this.bing.key)}`;

      const post = async (value, retried) => {
        this.bing.count += 1;
        const tokens = this.bing;
        const url = `${tokens.host}ttranslatev3?isVertical=1&IG=${tokens.ig}&IID=${tokens.iid}.${this.bing.count}`;
        const res = await this.requestScheduled(
          url,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: buildBody(value),
            credentials: "omit",
          },
          priority
        );
        if (res.status === 401 && !retried) {
          this.bing.ig = "";
          this.bing.token = "";
          this.bing.at = 0;
          await this.ensureBingTokens(true, priority);
          return post(value, true);
        }
        if (res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500) {
          const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(res.retryAfter) : 0;
          this.noteBingThrottle(retryAfterMs);
          throw Object.assign(new Error(`Bing unavailable (${res.status})`), {
            status: res.status,
            bingThrottled: true,
            retryAfter: res.retryAfter || "",
          });
        }
        if (res.status === 413) {
          throw Object.assign(new Error("Bing rejected oversized request (413)"), { status: 413 });
        }
        const payload = parseJsonSafe(res.text);
        const statusCode = payload?.StatusCode || payload?.statusCode || 200;
        if (statusCode === 205 && !retried) {
          await this.ensureBingTokens(true, priority);
          return post(value, true);
        }
        if (!Array.isArray(payload)) {
          const message = payload?.error?.message || payload?.message || "";
          const oversized = Object.assign(new Error(message || `Bing rejected request (${res.status})`), {
            status: res.status,
            payload,
          });
          if (ROOT.isBatchTooLargeError(oversized)) throw oversized;
          this.noteBingThrottle(0);
          throw Object.assign(new Error(`Bing returned no translation (${res.status || "no response"})`), {
            status: res.status >= 400 ? res.status : 502,
            bingThrottled: true,
          });
        }
        return payload?.[0]?.translations?.[0]?.text;
      };

      const flat = texts.map((t) => String(t || "").replace(/\s*\n+\s*/g, " "));
      if (!flat.some((t) => t.trim())) return texts.map(() => null);

      const SEP = "\n@@@\n";
      const SPLIT_RE = /\s*@@@\s*/;

      const translateChunkOfTexts = async (items, depth) => {
        const usable = items.filter((t) => t.trim());
        if (!usable.length) return items.map(() => null);
        if (items.length === 1) {
          const out = await post(items[0], false);
          return [this.sanitizeOutput(out, items[0])];
        }
        const canJoin = !items.some((text) => SPLIT_RE.test(String(text || "")));
        let joined = null;
        let joinError = null;
        if (canJoin) {
          try {
            joined = await post(items.join(SEP), false);
          } catch (error) {
            if (!ROOT.isBatchTooLargeError(error)) throw error;
            joinError = error;
          }
        }
        const parts = typeof joined === "string" ? joined.split(SPLIT_RE) : [];
        if (canJoin && parts.length === items.length) {
          return items.map((input, i) => this.sanitizeOutput(parts[i], input));
        }
        if (depth >= 5) {
          if (joinError) throw joinError;
          return items.map(() => null);
        }
        const mid = Math.ceil(items.length / 2);
        const left = await translateChunkOfTexts(items.slice(0, mid), depth + 1);
        const right = await translateChunkOfTexts(items.slice(mid), depth + 1);
        return left.concat(right);
      };

      const out = await translateChunkOfTexts(flat, 0);
      this.noteBingSuccess();
      return out;
    }

    noteRateLimited(retryAfterMs) {
      (ROOT.RateGovernor || {}).rateLimited?.(this, retryAfterMs);
    }

    noteSuccess() {
      (ROOT.RateGovernor || {}).success?.(this);
    }

    noteBingThrottle(retryAfterMs) {
      this.bingProbeInFlight = false;
      this.bingThrottleStreak = Math.min((this.bingThrottleStreak || 0) + 1, 6);
      const backoff = Math.min(
        this.bingThrottleMaxMs,
        this.bingThrottleBaseMs * Math.pow(2, this.bingThrottleStreak - 1)
      );
      const delay = Math.max(backoff, Number.isFinite(Number(retryAfterMs)) ? Number(retryAfterMs) : 0);
      this.bingCooldownUntil = Math.max(this.bingCooldownUntil || 0, Date.now() + delay);
    }

    noteBingSuccess() {
      this.bingThrottleStreak = 0;
      this.bingCooldownUntil = 0;
      this.bingProbeInFlight = false;
      this.noteSuccess();
    }

    schedule(task, priority) {
      return ROOT.RateGovernor.schedule(this, task, priority);
    }

    requestScheduled(url, init, priority) {
      return this.schedule(() => this.request(url, init), priority);
    }

    async fetchEdgeAuthToken(priority) {
      if (this.authPromise) return this.authPromise;
      this.authPromise = this.requestScheduled(
        EDGE_AUTH_URL,
        {
          method: "GET",
          credentials: "omit",
        },
        priority
      )
        .then(async (response) => {
          if (!response.ok) {
            throw Object.assign(new Error(`Edge auth failed (${response.status})`), { status: response.status });
          }
          const token = String(response.text || "").trim();
          if (!token) {
            throw new Error("Edge auth returned empty token");
          }
          this.authToken = token;
          this.authExpiresAt = decodeJwtExpiry(token);
          writeSharedTokens({ edge: { token, expiresAt: this.authExpiresAt } });
          this.authFailedUntil = 0;
          this.authFailStreak = 0;
          this.authCooldownMs = this.authBaseCooldownMs;
          return token;
        })
        .catch((error) => {
          this.authFailStreak = Math.min(this.authFailStreak + 1, 5);
          this.authCooldownMs = Math.min(
            this.authMaxCooldownMs,
            this.authBaseCooldownMs * Math.pow(2, this.authFailStreak - 1)
          );
          this.authFailedUntil = Date.now() + this.authCooldownMs;
          throw error;
        })
        .finally(() => {
          this.authPromise = null;
        });
      return this.authPromise;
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
        const bgResult = await runtimeMessage(payload);
        if (!bgResult) {
          throw new Error("empty background response");
        }
        return {
          ok: !!bgResult.ok,
          status: Number(bgResult.status || 0),
          statusText: String(bgResult.statusText || ""),
          text: String(bgResult.text || ""),
          retryAfter: String(bgResult.retryAfter || ""),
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

    async ensureToken(force, priority) {
      const skewMs = 60 * 1000;
      if (!force && this.authToken && Date.now() + skewMs < this.authExpiresAt) {
        return this.authToken;
      }
      const shared = force ? null : await readSharedTokens();
      const edge = shared && shared.edge;
      if (edge && edge.token && Date.now() + skewMs < Number(edge.expiresAt || 0)) {
        this.authToken = edge.token;
        this.authExpiresAt = Number(edge.expiresAt);
        return this.authToken;
      }
      if (Date.now() < this.authFailedUntil) {
        throw Object.assign(new Error("Edge auth temporarily unavailable"), { status: 503 });
      }
      return this.fetchEdgeAuthToken(priority);
    }

    normalizeTarget(targetLanguage) {
      const raw = String(targetLanguage || "en").trim();
      return raw || "en";
    }

    sanitizeOutput(value, input) {
      if (typeof value !== "string") return null;
      const out = value.trim();
      if (!out || out === String(input || "").trim()) return null;
      return out;
    }

    buildUrl(targetLanguage, sourceLanguage) {
      const query = new URLSearchParams();
      query.set("api-version", API_VERSION);
      query.append("to", this.normalizeTarget(targetLanguage));
      let from = String(sourceLanguage || "").trim();
      // The v3 API only knows the script-tagged Chinese codes; "zh-CN" is rejected with a 400.
      if (/^zh/i.test(from)) {
        from = /^zh[-_](tw|hk|mo|hant)/i.test(from) ? "zh-Hant" : "zh-Hans";
      }
      if (from && from !== "auto" && from !== "auto-detect") {
        query.set("from", from);
      }
      return `${API_URL}?${query.toString()}`;
    }

    async performTranslateRequest(url, body, headers, priority) {
      const response = await this.requestScheduled(
        url,
        {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        },
        priority
      );
      const payload = parseJsonSafe(response.text);
      if (!response.ok) {
        const code = response.status;
        if (code === 429 || code === 503 || code === 500) {
          const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(response.retryAfter) : 0;
          this.noteRateLimited(retryAfterMs);
        }
        const reason = payload?.error?.message || response.statusText || "request failed";
        throw Object.assign(new Error(`Microsoft translation failed (${code}): ${reason}`), {
          status: code,
          payload,
          retryAfter: response.retryAfter || "",
        });
      }
      this.noteSuccess();
      return Array.isArray(payload) ? payload : [];
    }

    async translateWithEdgeToken(texts, options, priority) {
      return ROOT.runGroupWithSizeSplit(
        texts,
        (group) => this.translateEdgeGroup(group, options, priority),
        5
      );
    }

    async translateEdgeGroup(texts, options, priority) {
      const token = await this.ensureToken(false, priority);
      const url = this.buildUrl(options?.targetLanguage, options?.sourceLanguage);
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      const body = texts.map((text) => ({ text }));
      const mapPayload = (payload) => {
        if (!Array.isArray(payload) || payload.length !== texts.length) {
          throw Object.assign(new Error("Microsoft translation returned mismatched rows"), {
            status: 502,
            reason: "malformed-response",
          });
        }
        return payload.map((row, index) => this.sanitizeOutput(row?.translations?.[0]?.text, texts[index]));
      };
      try {
        const payload = await this.performTranslateRequest(url, body, headers, priority);
        return mapPayload(payload);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          this.authToken = "";
          this.authExpiresAt = 0;
          const renewed = await this.ensureToken(true, priority);
          headers.Authorization = `Bearer ${renewed}`;
          const retryPayload = await this.performTranslateRequest(url, body, headers, priority);
          return mapPayload(retryPayload);
        }
        throw error;
      }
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

    async translate(texts, options) {
      if (!isArrayLikeTextList(texts)) return [];
      const safeTexts = texts.map((text) => String(text || ""));
      if (!safeTexts.some((text) => text.trim())) {
        return new Array(safeTexts.length).fill(null);
      }
      const groups = this.buildGroups(safeTexts);
      return ROOT.runEngineGroups(
        groups,
        (group) => this.translateChunk(group, options),
        this.groupConcurrency || 1
      );
    }

    async translateChunk(safeTexts, options) {
      const priority = options?.priority;
      let bingError = null;
      const bingReady = Date.now() >= (this.bingCooldownUntil || 0);
      const bingAllowed =
        (this.bingThrottleStreak || 0) === 0 ||
        (bingReady && !this.bingProbeInFlight);
      if (bingAllowed) {
        const probing = (this.bingThrottleStreak || 0) > 0;
        if (probing) this.bingProbeInFlight = true;
        try {
          const out = await this.translateWithBingWeb(safeTexts, options, priority);
          this.lastError = null;
          return out;
        } catch (error) {
          bingError = error;
          if (probing) this.bingProbeInFlight = false;
          if (!error?.bingThrottled) {
            const status = Number(error?.status) || 0;
            if (status === 0 || status === 401 || status === 403 || status === 429 || status >= 500) {
              const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(error?.retryAfter) : 0;
              this.noteBingThrottle(retryAfterMs);
            }
          }
        }
      }
      try {
        const out = await this.translateWithEdgeToken(safeTexts, options, priority);
        this.lastError = null;
        return out;
      } catch (edgeError) {
        this.lastError = "unavailable";
        throw edgeError?.status ? edgeError : bingError || edgeError;
      }
    }
  }

  ROOT.MicrosoftEngine = MicrosoftEngine;
})();
