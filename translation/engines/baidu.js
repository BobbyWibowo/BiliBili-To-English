(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const API_URL = "https://fanyi-api.baidu.com/api/trans/vip/translate";
  const PLAN_PROFILES = {
    // total concurrency includes the caption-reserved slot from RateGovernor:
    // non-caption in-flight capacity is baseMaxConcurrent - 1.
    standard: { maxItems: 20, maxChars: 1000, baseIntervalMs: 1000, baseMaxConcurrent: 2, groupConcurrency: 1 },
    advanced: { maxItems: 20, maxChars: 6000, baseIntervalMs: 120, baseMaxConcurrent: 3, groupConcurrency: 2 },
    enterprise: { maxItems: 20, maxChars: 6000, baseIntervalMs: 50, baseMaxConcurrent: 5, groupConcurrency: 4 },
  };

  function md5(input) {
    function rl(n, c) { return (n << c) | (n >>> (32 - c)); }
    function au(x, y) {
      const l = (x & 0xffff) + (y & 0xffff);
      const m = (x >> 16) + (y >> 16) + (l >> 16);
      return (m << 16) | (l & 0xffff);
    }
    function cmn(q, a, b, x, s, t) { return au(rl(au(au(a, q), au(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
    function toBytes(str) {
      const utf8 = unescape(encodeURIComponent(str));
      const out = [];
      for (let i = 0; i < utf8.length; i += 1) out.push(utf8.charCodeAt(i) & 0xff);
      return out;
    }
    function toBlocks(bytes) {
      const nblk = ((bytes.length + 8) >> 6) + 1;
      const blks = new Array(nblk * 16).fill(0);
      for (let i = 0; i < bytes.length; i += 1) {
        blks[i >> 2] |= bytes[i] << ((i % 4) * 8);
      }
      blks[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
      blks[nblk * 16 - 2] = bytes.length * 8;
      return blks;
    }
    const x = toBlocks(toBytes(input));
    let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    for (let i = 0; i < x.length; i += 16) {
      const oa = a, ob = b, oc = c, od = d;
      a = ff(a, b, c, d, x[i + 0], 7, -680876936); d = ff(d, a, b, c, x[i + 1], 12, -389564586);
      c = ff(c, d, a, b, x[i + 2], 17, 606105819); b = ff(b, c, d, a, x[i + 3], 22, -1044525330);
      a = ff(a, b, c, d, x[i + 4], 7, -176418897); d = ff(d, a, b, c, x[i + 5], 12, 1200080426);
      c = ff(c, d, a, b, x[i + 6], 17, -1473231341); b = ff(b, c, d, a, x[i + 7], 22, -45705983);
      a = ff(a, b, c, d, x[i + 8], 7, 1770035416); d = ff(d, a, b, c, x[i + 9], 12, -1958414417);
      c = ff(c, d, a, b, x[i + 10], 17, -42063); b = ff(b, c, d, a, x[i + 11], 22, -1990404162);
      a = ff(a, b, c, d, x[i + 12], 7, 1804603682); d = ff(d, a, b, c, x[i + 13], 12, -40341101);
      c = ff(c, d, a, b, x[i + 14], 17, -1502002290); b = ff(b, c, d, a, x[i + 15], 22, 1236535329);
      a = gg(a, b, c, d, x[i + 1], 5, -165796510); d = gg(d, a, b, c, x[i + 6], 9, -1069501632);
      c = gg(c, d, a, b, x[i + 11], 14, 643717713); b = gg(b, c, d, a, x[i + 0], 20, -373897302);
      a = gg(a, b, c, d, x[i + 5], 5, -701558691); d = gg(d, a, b, c, x[i + 10], 9, 38016083);
      c = gg(c, d, a, b, x[i + 15], 14, -660478335); b = gg(b, c, d, a, x[i + 4], 20, -405537848);
      a = gg(a, b, c, d, x[i + 9], 5, 568446438); d = gg(d, a, b, c, x[i + 14], 9, -1019803690);
      c = gg(c, d, a, b, x[i + 3], 14, -187363961); b = gg(b, c, d, a, x[i + 8], 20, 1163531501);
      a = gg(a, b, c, d, x[i + 13], 5, -1444681467); d = gg(d, a, b, c, x[i + 2], 9, -51403784);
      c = gg(c, d, a, b, x[i + 7], 14, 1735328473); b = gg(b, c, d, a, x[i + 12], 20, -1926607734);
      a = hh(a, b, c, d, x[i + 5], 4, -378558); d = hh(d, a, b, c, x[i + 8], 11, -2022574463);
      c = hh(c, d, a, b, x[i + 11], 16, 1839030562); b = hh(b, c, d, a, x[i + 14], 23, -35309556);
      a = hh(a, b, c, d, x[i + 1], 4, -1530992060); d = hh(d, a, b, c, x[i + 4], 11, 1272893353);
      c = hh(c, d, a, b, x[i + 7], 16, -155497632); b = hh(b, c, d, a, x[i + 10], 23, -1094730640);
      a = hh(a, b, c, d, x[i + 13], 4, 681279174); d = hh(d, a, b, c, x[i + 0], 11, -358537222);
      c = hh(c, d, a, b, x[i + 3], 16, -722521979); b = hh(b, c, d, a, x[i + 6], 23, 76029189);
      a = hh(a, b, c, d, x[i + 9], 4, -640364487); d = hh(d, a, b, c, x[i + 12], 11, -421815835);
      c = hh(c, d, a, b, x[i + 15], 16, 530742520); b = hh(b, c, d, a, x[i + 2], 23, -995338651);
      a = ii(a, b, c, d, x[i + 0], 6, -198630844); d = ii(d, a, b, c, x[i + 7], 10, 1126891415);
      c = ii(c, d, a, b, x[i + 14], 15, -1416354905); b = ii(b, c, d, a, x[i + 5], 21, -57434055);
      a = ii(a, b, c, d, x[i + 12], 6, 1700485571); d = ii(d, a, b, c, x[i + 3], 10, -1894986606);
      c = ii(c, d, a, b, x[i + 10], 15, -1051523); b = ii(b, c, d, a, x[i + 1], 21, -2054922799);
      a = ii(a, b, c, d, x[i + 8], 6, 1873313359); d = ii(d, a, b, c, x[i + 15], 10, -30611744);
      c = ii(c, d, a, b, x[i + 6], 15, -1560198380); b = ii(b, c, d, a, x[i + 13], 21, 1309151649);
      a = ii(a, b, c, d, x[i + 4], 6, -145523070); d = ii(d, a, b, c, x[i + 11], 10, -1120210379);
      c = ii(c, d, a, b, x[i + 2], 15, 718787259); b = ii(b, c, d, a, x[i + 9], 21, -343485551);
      a = au(a, oa); b = au(b, ob); c = au(c, oc); d = au(d, od);
    }
    const hex = (n) => {
      let s = "";
      for (let i = 0; i < 4; i += 1) {
        s += ((n >> (i * 8)) & 0xff).toString(16).padStart(2, "0");
      }
      return s;
    };
    return hex(a) + hex(b) + hex(c) + hex(d);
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

  class BaiduEngine {
    constructor() {
      this.name = "baidu";
      this.activePlan = "standard";
      this.maxItemsPerRequest = 20;
      this.maxCharsPerRequest = 1000;
      this.baseIntervalMs = 1000;
      this.minIntervalMs = 1000;
      this.maxIntervalMs = 6000;
      this.baseMaxConcurrent = 2;
      this.groupConcurrency = 1;
      this.consecutiveFailures = 0;
      this.retryAfterUntil = 0;
      this.lastRequestAt = 0;
      this.lastError = null;
      this.reportsErrors = true;
    }

    applyProfile(plan) {
      const next = PLAN_PROFILES[plan] ? plan : "standard";
      if (this.activePlan === next && this.maxCharsPerRequest === PLAN_PROFILES[next].maxChars) return;
      const profile = PLAN_PROFILES[next];
      this.activePlan = next;
      this.maxItemsPerRequest = profile.maxItems;
      this.maxCharsPerRequest = profile.maxChars;
      this.baseIntervalMs = profile.baseIntervalMs;
      this.minIntervalMs = profile.baseIntervalMs;
      this.maxIntervalMs = Math.max(6000, profile.baseIntervalMs * 6);
      this.baseMaxConcurrent = profile.baseMaxConcurrent;
      this.groupConcurrency = profile.groupConcurrency;
      this.consecutiveFailures = 0;
      this.retryAfterUntil = 0;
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
      const bg = await runtimeMessage(payload);
      if (!bg) throw new Error("empty background response");
      return {
        ok: !!bg.ok,
        status: Number(bg.status || 0),
        text: String(bg.text || ""),
        retryAfter: String(bg.retryAfter || ""),
      };
    }

    toBaiduLang(lang) {
      const lower = String(lang || "").toLowerCase().trim();
      if (!lower || lower === "auto" || lower === "auto-detect") return "auto";
      const map = {
        zh: "zh", "zh-cn": "zh", "zh-hans": "zh", "zh-hant": "cht", "zh-tw": "cht",
        en: "en", ja: "jp", fr: "fra", ru: "ru", vi: "vie", id: "id", ko: "kor",
        es: "spa", de: "de", pt: "pt", it: "it",
      };
      return map[lower] || lower.split("-")[0];
    }

    batchLimits(options) {
      const plan = PLAN_PROFILES[options?.baiduPlan] ? options.baiduPlan : this.activePlan;
      const profile = PLAN_PROFILES[plan] || PLAN_PROFILES.standard;
      return { maxItems: profile.maxItems, maxChars: profile.maxChars };
    }

    measureBatchUnit(text) {
      return String(text || "").length + 1;
    }

    buildGroups(texts, options) {
      return ROOT.buildTextGroups(texts, this.batchLimits(options), (text) => this.measureBatchUnit(text));
    }

    async translate(texts, options) {
      if (!Array.isArray(texts) || texts.length === 0) return [];
      const appid = String(options?.baiduAppid || "").trim();
      const secret = String(options?.baiduSecret || "").trim();
      if (!appid || !secret) {
        this.lastError = "missing-credentials";
        return new Array(texts.length).fill(null);
      }
      this.applyProfile(options?.baiduPlan);
      this.lastError = null;
      const from = this.toBaiduLang(options?.sourceLanguage);
      const to = this.toBaiduLang(options?.targetLanguage) || "en";
      const priority = options?.priority;
      const groups = this.buildGroups(texts, options);
      const context = { appid, secret, from, to };
      const runGroup = (group) => this.schedule(() => this.translateGroup(group, context), priority);
      return ROOT.runEngineGroups(
        groups,
        (group) => ROOT.runGroupWithSizeSplit(group, runGroup),
        this.groupConcurrency || 1
      );
    }

    async translateGroup(texts, ctx) {
      const items = texts.map((t) => String(t).replace(/[\r\n]+/g, " ").trim());
      const q = items.join("\n");
      const salt = String(Date.now());
      const sign = md5(ctx.appid + q + salt + ctx.secret);
      const body = new URLSearchParams({
        q,
        from: ctx.from,
        to: ctx.to,
        appid: ctx.appid,
        salt,
        sign,
      });
      const res = await this.request(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        credentials: "omit",
      });
      const data = parseJsonSafe(res.text);
      if (data && data.error_code) {
        const code = String(data.error_code);
        this.lastError = `${code}:${data.error_msg || ""}`;
        if (code === "54003" || code === "54005") {
          const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(res.retryAfter) : 0;
          this.noteRateLimited(retryAfterMs);
        }
        throw Object.assign(new Error(`Baidu error ${code} ${data.error_msg || ""}`), {
          status: res.status === 429 || code === "54003" ? 429 : undefined,
          reason: code === "54004" ? "quota-exceeded" : code === "54003" || code === "54005" ? "rate-limited" : undefined,
        });
      }
      if (!res.ok) {
        const status = Number(res.status) || 0;
        const retryAfterMs = ROOT.parseRetryAfterMs ? ROOT.parseRetryAfterMs(res.retryAfter) : 0;
        this.lastError = `http-${status}`;
        if (status === 429 || status >= 500) this.noteRateLimited(retryAfterMs);
        throw Object.assign(new Error(`Baidu request failed (${status})`), {
          status: status || undefined,
          reason: status === 429 ? "rate-limited" : status >= 500 ? "unavailable" : "http-error",
          retryAfter: res.retryAfter || "",
        });
      }
      const results = Array.isArray(data?.trans_result) ? data.trans_result : [];
      if (!results.length) {
        throw Object.assign(new Error("Baidu returned no trans_result"), {
          status: res.status >= 400 ? res.status : 502,
        });
      }
      this.noteSuccess();
      if (results.length === items.length) {
        let malformed = false;
        const output = items.map((input, i) => {
          if (typeof results[i]?.dst !== "string") malformed = true;
          const dst = typeof results[i]?.dst === "string" ? results[i].dst.trim() : "";
          return dst && dst !== input ? dst : null;
        });
        if (malformed) {
          this.lastError = "malformed-response";
          output.partialFailure = true;
        }
        return output;
      }
      const bySrc = new Map();
      results.forEach((r) => {
        if (r && typeof r.src === "string" && typeof r.dst === "string") {
          bySrc.set(r.src.trim(), r.dst.trim());
        }
      });
      let unresolved = 0;
      const output = items.map((input) => {
        if (!bySrc.has(input)) unresolved += 1;
        const dst = bySrc.get(input);
        return dst && dst !== input ? dst : null;
      });
      if (unresolved) {
        this.lastError = "malformed-response";
        output.partialFailure = true;
      }
      return output;
    }
  }

  ROOT.BaiduEngine = BaiduEngine;
  ROOT._md5 = md5;
})();
