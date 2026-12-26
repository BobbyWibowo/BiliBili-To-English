(function () {
  const ROOT = (window.BTE = window.BTE || {});

  const NEGATIVE_CACHE_SENTINEL = "__BTE_NO_TRANSLATION__";
  const NEGATIVE_CACHE_TTL_MS = 2 * 60 * 1000;
  const CACHE_KEY_VERSION = "v1";
  const CACHE_KEY_ENGINE_VERSIONS = Object.freeze({
    google: 2,
    microsoft: 2,
    baidu: 2,
  });
  const CACHE_GET_BATCH_SIZE = 300;

  const COUNT_LABEL_MAX_CHARS = 4;
  const COUNT_UNIT_VALUE = {
    亿: 1e8, 億: 1e8,
    千万: 1e7, 千萬: 1e7,
    百万: 1e6, 百萬: 1e6,
    十万: 1e5, 十萬: 1e5,
    万: 1e4, 萬: 1e4,
    千: 1e3,
  };
  const COUNT_UNIT = "亿|億|千万|千萬|百万|百萬|十万|十萬|万|萬|千";
  const COUNT_PART = new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + COUNT_UNIT + ")", "g");
  const CHINESE_COUNT = new RegExp("(?:\\d+(?:\\.\\d+)?\\s*(?:" + COUNT_UNIT + "))+", "g");
  const HOT_CACHE_LIMIT = 500;

  function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  class LruCache {
    constructor(limit) {
      this.limit = Math.max(50, limit || 10000);
      this.map = new Map();
    }

    setLimit(limit) {
      this.limit = Math.max(50, limit || 10000);
      this.prune();
    }

    get(key) {
      if (!this.map.has(key)) return undefined;
      const value = this.map.get(key);
      this.map.delete(key);
      this.map.set(key, value);
      return value;
    }

    set(key, value) {
      if (this.map.has(key)) {
        this.map.delete(key);
      }
      this.map.set(key, value);
      this.prune();
    }

    delete(key) {
      this.map.delete(key);
    }

    has(key) {
      return this.map.has(key);
    }

    clear() {
      this.map.clear();
    }

    prune() {
      while (this.map.size > this.limit) {
        const oldest = this.map.keys().next().value;
        this.map.delete(oldest);
      }
    }
  }

  class TranslationManager {
    constructor(settingsManager) {
      this.settingsManager = settingsManager;
      this.settings = null;
      const googleEngine = typeof ROOT.GoogleEngine === "function" ? new ROOT.GoogleEngine() : null;
      const deeplEngine = typeof ROOT.DeepLEngine === "function" ? new ROOT.DeepLEngine() : null;
      const microsoftEngine = typeof ROOT.MicrosoftEngine === "function" ? new ROOT.MicrosoftEngine() : null;
      const azureEngine = typeof ROOT.AzureEngine === "function" ? new ROOT.AzureEngine() : null;
      const yandexEngine = typeof ROOT.YandexEngine === "function" ? new ROOT.YandexEngine() : null;
      const baiduEngine = typeof ROOT.BaiduEngine === "function" ? new ROOT.BaiduEngine() : null;
      const youdaoEngine = typeof ROOT.YoudaoEngine === "function" ? new ROOT.YoudaoEngine() : null;
      const papagoEngine = typeof ROOT.PapagoEngine === "function" ? new ROOT.PapagoEngine() : null;
      this.engines = {
        google: googleEngine,
        deepl: deeplEngine,
        microsoft: microsoftEngine,
        azure: azureEngine,
        yandex: yandexEngine,
        baidu: baiduEngine,
        youdao: youdaoEngine,
        papago: papagoEngine,
      };
      this.memoryCache = new LruCache(HOT_CACHE_LIMIT);
      this.sessionCache = new Map();
      this.sessionBytes = 0;
      this.SESSION_TTL_MS = 10 * 60 * 1000;
      this.SESSION_MAX_BYTES = 1024 * 1024;
      this.SESSION_TARGET_BYTES = 700 * 1024;
      this._lastSessionSweep = 0;

      this.IMPORTANT_MAX_LEN = 40;
      this.seenCounts = new Map();
      this.pendingPromotion = new Set();
      this.SEEN_COUNTS_MAX = 4000;
      this.pendingCachePuts = new Map();
      this.cachePutScheduled = false;
      this.pendingPersistRequests = new Set();
      this.pending = new Map();
      this.pendingDeferreds = new Set();
      this.cacheGeneration = 0;
      this._optionCallbackIds = new WeakMap();
      this._optionCallbackSeq = 0;
      this.knownOutputs = new Map();
      this.ready = false;
      this.changeUnsubscribe = null;
      this.singleQueue = [];
      this.singleQueueTimer = null;
      this.singleQueueDelayMs = 16;
      this.maxConcurrentBatches = 3;
      this._batchDurationSamples = [];
      this.statusListener = null;
      this.lastStatusOk = true;
      this._failStreak = 0;
      this._statusErrorThreshold = 3;
      this._engineWarnAt = {};
      this.engineStatus = null;
      this.properNouns = typeof ROOT.ProperNounResolver === "function" ? new ROOT.ProperNounResolver() : null;
      this.nameListeners = new Set();
      if (this.properNouns) {
        this.properNouns.onResolved = (phrase, label) => this.nameListeners.forEach((fn) => {
          try { fn(phrase, label); } catch (_error) { }
        });
      }
      // Failed text waits before it is retried; several callers poll.
      this.failureBackoff = new Map();
      this.FAILURE_BACKOFF_MIN_MS = 5000;
      this.FAILURE_BACKOFF_MAX_MS = 60000;
    }

    isBackingOff(key) {
      const entry = this.failureBackoff.get(key);
      if (!entry) return false;
      if (Date.now() < entry.until) return true;
      return false;
    }

    noteFailure(key) {
      const prev = this.failureBackoff.get(key);
      const delay = prev ? Math.min(this.FAILURE_BACKOFF_MAX_MS, prev.delay * 2) : this.FAILURE_BACKOFF_MIN_MS;
      this.failureBackoff.delete(key);
      this.failureBackoff.set(key, { until: Date.now() + delay, delay });
      if (this.failureBackoff.size > 5000) {
        this.failureBackoff.delete(this.failureBackoff.keys().next().value);
      }
    }

    officialName(normalizedRaw) {
      if (!this.properNouns || !this.properNouns.enabled) return null;
      this.properNouns.observe(normalizedRaw);
      return this.properNouns.lookup(normalizedRaw) || null;
    }

    onNameResolved(listener) {
      this.nameListeners.add(listener);
      return () => this.nameListeners.delete(listener);
    }

    applyProperNoun(sourceText, translated) {
      if (!this.properNouns || !this.properNouns.enabled) return translated;
      const canonical = this.properNouns.lookup(sourceText);
      return canonical || translated;
    }

    getEngineStatus() {
      return this.engineStatus || { selected: null, active: null, fellBack: false, reason: null, ok: true, at: 0 };
    }

    _recordEngineStatus(primaryEngine, usedEngineBatch, anyTranslated, threw) {
      // A batch where every engine answered but nothing changed (English titles, numbers,
      // usernames, emoji) is not an engine failure. Recording it as one made the popup report
      // "Google Translate is unavailable / reason: failed" while Google was working fine.
      if (!anyTranslated && !threw) return;
      const usedEngines = anyTranslated ? usedEngineBatch.filter(Boolean) : [];
      const fallbackEngine = usedEngines.find((engine) => engine !== primaryEngine) || null;
      const active = anyTranslated ? (fallbackEngine || usedEngines[0] || primaryEngine) : null;
      const fellBack = !!(anyTranslated && fallbackEngine);
      let reason = null;
      if (fellBack || !anyTranslated) {
        const engine = this.engines[primaryEngine];
        reason = (engine && engine.lastError) || (anyTranslated ? "unavailable" : "failed");
      }
      this.engineStatus = {
        selected: primaryEngine,
        active: active || primaryEngine,
        fellBack,
        reason,
        ok: !!anyTranslated,
        at: Date.now(),
      };
    }

    _warnEngineThrottled(engineName, error) {
      if (ROOT.isExtensionAlive && !ROOT.isExtensionAlive()) return;
      const now = Date.now();
      if (now - (this._engineWarnAt[engineName] || 0) < 30000) return;
      this._engineWarnAt[engineName] = now;
      console.warn(`BTE ${engineName} unavailable, falling back:`, error && error.message ? error.message : error);
    }

    setStatusListener(fn) {
      this.statusListener = typeof fn === "function" ? fn : null;
    }

    notifyStatus(state) {
      const s = state === true ? "ok" : state === false ? "error" : state;
      this.lastStatusOk = s !== "error";
      if (this.statusListener) {
        try {
          this.statusListener(s);
        } catch (_error) {
        }
      }
    }

    emitPartial(options, payload) {
      if (typeof options?.onPartial !== "function") return;
      try {
        options.onPartial(payload);
      } catch (_error) {
      }
    }

    async initialize() {
      if (this.ready) return;
      this.settings = await this.settingsManager.initialize();
      this.memoryCache.setLimit(Math.min(HOT_CACHE_LIMIT, this.settings.cache.maxEntries));
      this.changeUnsubscribe = this.settingsManager.onChange((nextSettings) => {
        const prevLanguage = this.settings && this.settings.targetLanguage;
        const prevCacheEnabled = this.settings?.cache?.enabled;
        this.settings = nextSettings;
        if (this.properNouns) {
          this.properNouns.setEnabled(nextSettings.learn && nextSettings.learn.properNouns);
          this.properNouns.setTargetLanguage(nextSettings.targetLanguage);
        }
        this.memoryCache.setLimit(Math.min(HOT_CACHE_LIMIT, nextSettings.cache.maxEntries));
        if (!nextSettings.cache.enabled) {
          if (prevCacheEnabled !== false) this.cacheGeneration += 1;
          this.memoryCache.clear();
          this.sessionCache.clear();
          this.sessionBytes = 0;
          this.pendingPromotion.clear();
          this.pendingCachePuts.clear();
          this.cachePutScheduled = false;
        }
        if (prevLanguage && prevLanguage !== nextSettings.targetLanguage) {
          this.dropCachesForOtherLanguages(nextSettings.targetLanguage);
        }
      });
      if (this.properNouns) {
        this.properNouns.setEnabled(this.settings.learn && this.settings.learn.properNouns);
        this.properNouns.setTargetLanguage(this.settings.targetLanguage);
      }
      this.ready = true;
      this.warmUpEngines();
    }

    warmUpEngines() {
      try {
        if (!this.settings || !this.settings.enabled) return;
        const engine = this.resolveEngine(this.settings, null);
        const microsoft = this.engines.microsoft;
        if (engine === "microsoft" && microsoft && typeof microsoft.ensureToken === "function") {
          Promise.resolve(microsoft.ensureToken()).catch(() => {});
        }
        const yandex = this.engines.yandex;
        if (engine === "yandex" && yandex && typeof yandex.ensureSid === "function") {
          Promise.resolve(yandex.ensureSid(false)).catch(() => {});
        }
        if (engine === "google") this.preconnect("https://translate.googleapis.com");
      } catch (_error) {
      }
    }

    preconnect(origin) {
      try {
        if (typeof document === "undefined" || window.top !== window.self) return;
        const add = () => {
          if (!document.head || document.querySelector(`link[data-bte-preconnect="${origin}"]`)) return;
          const link = document.createElement("link");
          link.rel = "preconnect";
          link.href = origin;
          link.crossOrigin = "anonymous";
          link.setAttribute("data-bte-owned", "1");
          link.setAttribute("data-bte-preconnect", origin);
          document.head.appendChild(link);
        };
        if (document.head) add();
        else document.addEventListener("DOMContentLoaded", add, { once: true });
      } catch (_error) {
      }
    }

    destroy() {
      this.cacheGeneration += 1;
      if (this.changeUnsubscribe) {
        this.changeUnsubscribe();
        this.changeUnsubscribe = null;
      }
      if (this.singleQueueTimer) {
        clearTimeout(this.singleQueueTimer);
        this.singleQueueTimer = null;
      }
      this.settlePendingWork();
      this.pending.clear();
      this.pendingCachePuts.clear();
      this.cachePutScheduled = false;
    }

    normalizeWhitespacePreservingLines(text) {
      const s = String(text || "");
      if (!s) return "";
      if (!s.includes("\r") && !s.includes("\n")) {
        return s.replace(/\s+/g, " ").trim();
      }
      return s
        .replace(/\r/g, "")
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter((line) => line.length > 0)
        .join("\n")
        .trim();
    }

    normalizeText(text) {
      return this.normalizeWhitespacePreservingLines(text);
    }

    applyBoundarySpacing(text, options) {
      const s = String(text || "");
      if (!s) return s;
      if (/https?:\/\//.test(s)) return s;
      if (!/[A-Za-z0-9+\/|]/.test(s)) return s;
      const protected_ = [];
      const protect = (m) => {
        protected_.push(m);
        return `\x02${protected_.length - 1}\x03`;
      };
      let working = s.replace(/\bBV[1-9A-Za-z]{10}\b/g, protect);
      if (!options || options.cjkDigits !== false) {
        working = working
          .replace(/([\u4e00-\u9fff])(\d)/g, "$1 $2")
          .replace(/(\d)([\u4e00-\u9fff])/g, "$1 $2");
      }
      working = working
        .replace(/([A-Za-z0-9])([+|])([A-Za-z0-9])/g, "$1 $2 $3")
        .replace(/\s{2,}/g, " ");
      if (protected_.length) {
        working = working.replace(/\x02(\d+)\x03/g, (_, i) => protected_[Number(i)]);
      }
      return working;
    }

    groupDigits(value) {
      if (!Number.isFinite(value)) return String(value);
      return (Math.round(value * 100) / 100).toLocaleString("en-US");
    }

    formatCompactCount(value, targetLanguage, style) {
      if (!Number.isFinite(value)) return String(value);
      const long = style === "long";
      let out;
      try {
        out = new Intl.NumberFormat(String(targetLanguage || "en"), {
          notation: "compact",
          compactDisplay: long ? "long" : "short",
          maximumFractionDigits: 1,
        }).format(value);
      } catch (_error) {
        return this.groupDigits(value);
      }
      if (long) return out;
      return out.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
    }

    countStyleFor(text) {
      const remainder = String(text || "")
        .replace(CHINESE_COUNT, "")
        .replace(/[\s　+＋~～\-—]/g, "");
      if (/[。．.!！?？,，、;；:：]/.test(remainder)) return "long";
      return remainder.length <= COUNT_LABEL_MAX_CHARS ? "short" : "long";
    }

    resolveTargetLanguage(targetLanguage) {
      if (targetLanguage) return targetLanguage;
      if (this.settings && this.settings.targetLanguage) return this.settings.targetLanguage;
      return window.languageManager && window.languageManager.getCurrentLanguage
        ? window.languageManager.getCurrentLanguage()
        : "en";
    }

    parseCountChain(chain) {
      let total = 0;
      let matched = false;
      COUNT_PART.lastIndex = 0;
      let part;
      while ((part = COUNT_PART.exec(chain)) !== null) {
        const unitValue = COUNT_UNIT_VALUE[part[2]];
        if (!unitValue) continue;
        total += Number(part[1]) * unitValue;
        matched = true;
      }
      return matched ? total : null;
    }

    expandChineseCounts(text, targetLanguage) {
      const s = String(text || "");
      if (!/[万亿萬億千]/.test(s)) return s;
      const style = this.countStyleFor(s);
      return s.replace(CHINESE_COUNT, (chain) => {
        const value = this.parseCountChain(chain);
        return value === null ? chain : this.formatCompactCount(value, targetLanguage, style);
      });
    }

    localizeCountOnly(normalizedRaw, targetLanguage) {
      if (!/[万亿萬億千]/.test(normalizedRaw)) return null;
      const remainder = normalizedRaw.replace(CHINESE_COUNT, "").replace(/[\s　+＋~～\-—]/g, "");
      if (remainder) return null;
      return this.expandChineseCounts(normalizedRaw, this.resolveTargetLanguage(targetLanguage)) || null;
    }

    preprocessInputTextInfo(text, targetLanguage) {
      const target = this.resolveTargetLanguage(targetLanguage);
      const counted = this.expandChineseCounts(text, target);
      const glossaryResult = this.applyGlossaryInlineInfo(counted, target);
      const withGlossary = glossaryResult.text;
      const withSlang = ROOT.Slang ? ROOT.Slang.inline(withGlossary, target) : withGlossary;
      const spaced = this.applyBoundarySpacing(withSlang);
      return { text: this.normalizeText(spaced), glossaryApplied: glossaryResult.applied };
    }

    preprocessInputText(text, targetLanguage) {
      return this.preprocessInputTextInfo(text, targetLanguage).text;
    }

    hasUntranslatedSourceText(text) {
      for (const char of String(text || "")) {
        if (/\p{L}/u.test(char) && !/\p{Script=Latin}/u.test(char)) return true;
      }
      return false;
    }

    targetAllowsCjkOutput(targetLanguage) {
      return String(targetLanguage || "en").trim().toLowerCase().split(/[-_]/)[0] === "ja";
    }

    containsUntranslatedCjkOutput(text, targetLanguage) {
      if (this.targetAllowsCjkOutput(targetLanguage)) return false;
      return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
        String(text || "")
      );
    }

    sourceRequiresTranslation(text, targetLanguage) {
      if (this.targetAllowsCjkOutput(targetLanguage)) return false;
      return this.hasUntranslatedSourceText(text);
    }

    completedGlossaryResult(prepared, normalizedRaw, options) {
      if (this.hasUntranslatedSourceText(prepared)) return null;
      return this.postprocessTranslationText(prepared, normalizedRaw, options) || prepared;
    }

    getChatSlangLine(normalizedRaw, targetLanguage, options) {
      if (!ROOT.Slang || typeof ROOT.Slang.line !== "function") return null;
      const area = options && options.area;
      if (area !== "comments" && area !== "danmaku") return null;
      return ROOT.Slang.line(normalizedRaw, this.resolveTargetLanguage(targetLanguage), area) || null;
    }

    localAnswer(normalizedRaw, targetLanguage, area) {
      const counted = this.localizeCountOnly(normalizedRaw, targetLanguage);
      if (counted) return counted;
      if (!ROOT.Slang) return null;
      const target = this.resolveTargetLanguage(targetLanguage);
      const line = ROOT.Slang.line(normalizedRaw, target, area);
      if (line) return line;
      // Nothing Chinese left once the slang is given its meaning: that already is the translation.
      if (/[\u3400-\u9fff]/.test(normalizedRaw)) {
        const swapped = ROOT.Slang.inline(normalizedRaw, target);
        if (swapped !== normalizedRaw && !/[\u3400-\u9fff]/.test(swapped)) {
          return this.postprocessTranslationText(swapped, normalizedRaw, { targetLanguage: target }) || swapped;
        }
      }
      return null;
    }

    toTitleCase(text) {
      const small = new Set(["a", "an", "the", "and", "or", "of", "in", "on", "at", "to", "for", "with", "by", "vs"]);
      return String(text || "")
        .split(/\s+/)
        .filter(Boolean)
        .map((word, index) => {
          if (/[A-Z]/.test(word)) return word.charAt(0).toUpperCase() + word.slice(1);
          if (index > 0 && small.has(word)) return word;
          return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(" ");
    }

    shouldTitleCase(text) {
      const value = String(text || "").trim();
      if (!value) return false;
      if (/[.?!,:;]/.test(value)) return false;
      const words = value.split(/\s+/);
      if (words.length > 4) return false;
      return words.every((word) => /^[A-Za-z][A-Za-z-]*$/.test(word));
    }

    // Full-width punctuation a translator left next to Latin text: "done。" -> "done."
    westernPunctuation(text) {
      if (!/[。，！？：；、（）「」『』《》【】]/.test(text)) return text;
      const map = {
        "。": ".",
        "，": ",",
        "！": "!",
        "？": "?",
        "：": ":",
        "；": ";",
        "、": ",",
        "（": "(",
        "）": ")",
        "「": "\"",
        "」": "\"",
        "『": "'",
        "』": "'",
        "《": "\"",
        "》": "\"",
        "【": "[",
        "】": "]",
      };
      const sentence = /[。，！？：；、]/;
      const openers = { "（": "(", "「": "\"", "『": "'", "《": "\"", "【": "[" };
      return text
        .replace(/([A-Za-z0-9'")\].!?…])(?:\s*([。，！？：；、）」』》】]))+/g, (match, before) => {
          let mapped = "";
          let hasSentence = false;
          for (const char of match.slice(before.length)) {
            if (!map[char]) continue;
            mapped += map[char];
            if (sentence.test(char)) hasSentence = true;
          }
          return before + mapped + (hasSentence ? " " : "");
        })
        .replace(/([A-Za-z0-9.,!?])?\s*([（「『《【])\s*([A-Za-z0-9])/g, (_m, before, open, ch) =>
          (before ? `${before} ` : "") + openers[open] + ch
        )
        .replace(/ +$/g, "")
        .replace(/ +\n/g, "\n");
    }

    decodeEntities(text, input) {
      if (!text.includes("&")) return text;
      const src = String(input || "");
      return text.replace(/&(#39|#x27|#34|quot|apos|amp|lt|gt|nbsp);/g, (m, name) => {
        if (src.includes(m)) return m;
        return { "#39": "'", "#x27": "'", "#34": '"', quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", nbsp: " " }[name];
      });
    }

    postprocessTranslationText(value, input, options) {
      if (typeof value !== "string") return null;
      let out = this.normalizeWhitespacePreservingLines(this.decodeEntities(value, input));
      const target = String((options && options.targetLanguage) || "en").toLowerCase();
      out = this.applyBoundarySpacing(out, { cjkDigits: !/^(ja|zh)/.test(target) });
      if (!/^(ja|zh|ko)/.test(target)) out = this.westernPunctuation(out);
      out = out
        .replace(/\s+([,.;:!?])/g, "$1")
        .replace(/([([{])\s+/g, "$1")
        .replace(/\s+([)\]}])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .replace(/(\w)\s+['\u2019\u02bc]\s*(\w)/g, "$1'$2")
        .replace(/(\w)\s*['\u2019\u02bc]\s+(\w)/g, "$1'$2")
        .replace(/[\u2019\u02bc]/g, "'")
        .replace(/(\d)\s+\/\s+([a-zA-Z])/g, "$1/$2")
        .replace(/\/\s+([a-zA-Z])/g, "/$1")
        .trim();
      if (input && input.includes("\n") && !out.includes("\n")) {
        const restored = out.replace(/\s+([\u2460-\u2473\u2474-\u2487\u2488-\u249b])/g, "\n$1");
        if (restored.includes("\n")) out = restored.trimStart();
      }
      out = this.repairShouting(input, out);
      out = this.applyEnglishGrammar(out, options);
      out = this.applyProperNoun(input, out);
      out = this.applyCaseShape(input, out);
      if (options?.titleCase && this.shouldTitleCase(out)) {
        out = this.toTitleCase(out);
      }
      if (!out) return null;
      if (out === input) return null;
      return this.restoreGlossaryText(out) || out;
    }

    applyEnglishGrammar(text, options) {
      const target = String((options && options.targetLanguage) || "en").toLowerCase();
      if (!target.startsWith("en")) return text;
      let out = String(text || "");
      if (!out) return out;

      const vowelSound = (word) => {
        const resolved = this.restoreGlossaryText(word);
        const w = String(resolved || word).toLowerCase();
        if (/^(hour|honest|honou?r|heir)/.test(w)) return true;
        if (/^(uni|use|user|usu|euro|eu|one|once|ubiq)/.test(w)) return false;
        return /^[aeiou]/.test(w);
      };
      out = out.replace(/\b(a|an)\s+([A-Za-z][\w'-]*)/g, (match, article, word) => {
        const resolvedWord = this.restoreGlossaryText(word) || word;
        if (word.length > 1 && word === word.toUpperCase() && resolvedWord === word) return match;
        const needsAn = vowelSound(resolvedWord);
        const isUpper = article[0] === article[0].toUpperCase();
        const fixed = needsAn ? "an" : "a";
        return (isUpper ? fixed[0].toUpperCase() + fixed.slice(1) : fixed) + " " + word;
      });

      out = out.replace(/\bi\b(?!\.\w)/g, "I");

      out = out
        .replace(/\s+([,.;:!?%])/g, "$1")
        .replace(/([,;])(?=[^\s\d])/g, "$1 ")
        .replace(/(\b[A-Za-z][a-z]+[.!?])(?=[A-Z][a-z])/g, "$1 ")
        .replace(/([a-z][!?])(?=[a-z])/g, "$1 ")
        .replace(/\s{2,}/g, " ")
        .replace(/\(\s+/g, "(").replace(/\s+\)/g, ")")
        .trim();

      const abbreviation = /(?:\b(?:[A-Za-z]\.){1,3}|\b(?:vs|etc|approx|ep|vol|no|mr|mrs|ms|dr|st|feat|ft)\.)\s+$/i;
      const abbreviationWindow = 32;
      out = out.replace(/([.!?]\s+|\n)([a-z])/g, (m, lead, ch, offset) => {
        if (lead.charAt(0) === ".") {
          const prefix = out.slice(Math.max(0, offset - abbreviationWindow), offset + lead.length);
          if (abbreviation.test(prefix)) return m;
        }
        return lead + ch.toUpperCase();
      });

      return out;
    }

    // Batched lines sometimes come back in ALL CAPS; the source was not shouting, so neither is the line.
    // The whole reply in capitals (a batch the translator shouted): short items can't be judged alone.
    batchShouted(outputs, items) {
      let letters = 0;
      let upper = 0;
      let sourceUpper = 0;
      (outputs || []).forEach((out, i) => {
        const found = this.stripGlossaryTokens(out).match(/[A-Za-z]/g) || [];
        letters += found.length;
        upper += found.filter((c) => c <= "Z").length;
        sourceUpper += (
          this.stripGlossaryTokens(items[i] && items[i].text).match(/[A-Z]/g) || []
        ).length;
      });
      return letters >= 8 && upper / letters >= 0.9 && sourceUpper < upper / 4;
    }

    repairShouting(input, output, force) {
      if (!output || !/[A-Z]{2}/.test(output)) return output;
      if (force) {
        const keepAll = new Set(
          (this.stripGlossaryTokens(input).match(/[A-Z][A-Z0-9]+/g) || []).map((w) => w.toLowerCase())
        );
        const lowered = String(output).toLowerCase().replace(/[a-z][a-z0-9]*/g, (w) => (keepAll.has(w) ? w.toUpperCase() : w));
        return lowered.replace(/\bi(?=\b|'(?:m|ll|ve|d)\b)/g, "I").replace(/(^\s*|[.!?…]\s+|\n\s*)([a-z])/g, (_m, lead, ch) => lead + ch.toUpperCase());
      }
      if (!/[A-Z]{3}/.test(this.stripGlossaryTokens(output))) return output;
      const src = this.stripGlossaryTokens(input);
      const srcLetters = src.match(/[A-Za-z]/g) || [];
      if (srcLetters.length >= 6 && srcLetters.filter((c) => c <= "Z").length / srcLetters.length >= 0.8) return output;
      const keep = new Set((src.match(/[A-Z][A-Z0-9]+/g) || []).map((w) => w.toLowerCase()));
      return String(output).split("\n").map((line) => {
        const cleanLine = this.stripGlossaryTokens(line);
        const letters = cleanLine.match(/[A-Za-z]/g) || [];
        const words = cleanLine.match(/[A-Za-z]+/g) || [];
        if (letters.length < 6 || words.length < 2) return line;
        if (letters.filter((c) => c <= "Z").length / letters.length < 0.8) return line;
        return line
          .toLowerCase()
          .replace(/[A-Za-z][A-Za-z0-9]*/g, (w) => (keep.has(w) ? w.toUpperCase() : w))
          .replace(/\bi(?=\b|'(?:m|ll|ve|d)\b)/g, "I")
          .replace(/(^\s*|[.!?…]\s+)([a-z])/g, (_m, lead, ch) => lead + ch.toUpperCase());
      }).join("\n");
    }

    applyCaseShape(input, output) {
      if (!input || !output) return output;
      const inFirst = input.trim().charAt(0);
      const outTrimmed = output.trim();
      const outFirst = outTrimmed.charAt(0);
      if (!inFirst || !outFirst) return output;
      if (/[A-Z]/.test(inFirst) && /[a-z]/.test(outFirst)) {
        return outFirst.toUpperCase() + outTrimmed.slice(1);
      }
      if (/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff]/.test(inFirst) && /[a-z]/.test(outFirst)) {
        const firstWord = outTrimmed.split(/\s/)[0];
        if (/^[a-z]+[A-Z]/.test(firstWord) || /[./]/.test(firstWord)) return output;
        return outFirst.toUpperCase() + outTrimmed.slice(1);
      }
      return output;
    }

    buildResult(translation, source, fromCache) {
      return {
        translation: translation || null,
        source: source || null,
        engine: source || null,
        fromCache: !!fromCache,
      };
    }

    applyCachedTitleCase(value, options) {
      if (!value || value === NEGATIVE_CACHE_SENTINEL || !options?.titleCase) return value;
      if (typeof this.shouldTitleCase === "function" && !this.shouldTitleCase(value)) return value;
      return typeof this.toTitleCase === "function" ? this.toTitleCase(value) : value;
    }

    buildKey(engine, sourceLanguage, targetLanguage, text) {
      if (ROOT.CacheStore && typeof ROOT.CacheStore.cacheKey === "function") {
        return ROOT.CacheStore.cacheKey(engine, sourceLanguage, targetLanguage, text);
      }
      const engineVersion = Number(CACHE_KEY_ENGINE_VERSIONS[String(engine || "")]);
      const engineToken =
        Number.isInteger(engineVersion) && engineVersion > 1 ? `${engine}@${engineVersion}` : engine;
      return `${CACHE_KEY_VERSION}::${engineToken}::${sourceLanguage || "auto"}::${targetLanguage}::${text}`;
    }

    getDictionaryTranslation(text) {
      if (!window.languageManager || typeof window.languageManager.getTranslation !== "function") {
        return null;
      }
      return window.languageManager.getTranslation(text) || null;
    }

    getDictionaryAnswer(normalizedRaw, prepared, options) {
      if (options && options.skipDictionary) return null;
      const dictHit = this.getDictionaryTranslation(normalizedRaw) || this.getDictionaryTranslation(prepared);
      if (!dictHit) return null;
      return this.postprocessTranslationText(dictHit, prepared, options) || dictHit;
    }

    applyGlossaryInlineInfo(text, targetLanguage) {
      if (!ROOT.Glossary) return { text, applied: false };
      if (!this.settings || !this.settings.learn || this.settings.learn.glossary !== true) {
        return { text, applied: false };
      }
      if (typeof ROOT.Glossary.inlineProtectedInfo === "function") {
        return ROOT.Glossary.inlineProtectedInfo(text, targetLanguage);
      }
      if (typeof ROOT.Glossary.inlineProtected === "function") {
        const next = ROOT.Glossary.inlineProtected(text, targetLanguage);
        return { text: next, applied: next !== text };
      }
      if (typeof ROOT.Glossary.inline !== "function") return { text, applied: false };
      const next = ROOT.Glossary.inline(text, targetLanguage);
      return { text: next, applied: next !== text };
    }

    applyGlossaryInline(text, targetLanguage) {
      return this.applyGlossaryInlineInfo(text, targetLanguage).text;
    }

    restoreGlossaryText(text) {
      if (!ROOT.Glossary || typeof ROOT.Glossary.restore !== "function") return text;
      return ROOT.Glossary.restore(text);
    }

    stripGlossaryTokens(text) {
      if (!ROOT.Glossary || typeof ROOT.Glossary.stripProtectedTokens !== "function") {
        return String(text || "");
      }
      return ROOT.Glossary.stripProtectedTokens(text);
    }

    hasMissingGlossaryTokens(source, translated) {
      if (!ROOT.Glossary || typeof ROOT.Glossary.missingTokens !== "function") return false;
      return ROOT.Glossary.missingTokens(source, translated);
    }

    getGlossaryExact(text, targetLanguage, options) {
      if (!ROOT.Glossary || typeof ROOT.Glossary.exact !== "function") return null;
      if (!this.settings || !this.settings.learn || this.settings.learn.glossary !== true) return null;
      const exact = ROOT.Glossary.exact(text, targetLanguage);
      if (exact) return exact;
      if (typeof ROOT.Glossary.exactEnvelope !== "function") return null;
      const envelope = ROOT.Glossary.exactEnvelope(text, targetLanguage);
      if (!envelope) return null;
      return (
        this.postprocessTranslationText(envelope, text, {
          ...(options || {}),
          targetLanguage,
        }) || envelope
      );
    }

    resolveEngineChain(settings, options) {
      const chain = [];
      const isConfigured = (name) => {
        if (name === "deepl") {
          return !!(settings.deepl && settings.deepl.apiKey && settings.deepl.apiKey.trim());
        }
        if (name === "azure") {
          return !!(settings.azure && settings.azure.apiKey && settings.azure.apiKey.trim());
        }
        if (name === "baidu") {
          return !!(settings.baidu && settings.baidu.appid && settings.baidu.appid.trim() &&
            settings.baidu.secret && settings.baidu.secret.trim());
        }
        if (name === "youdao") {
          return !!(settings.youdao && settings.youdao.appKey && settings.youdao.appKey.trim() &&
            settings.youdao.appSecret && settings.youdao.appSecret.trim());
        }
        if (name === "papago") {
          return !!(settings.papago && settings.papago.clientId && settings.papago.clientId.trim() &&
            settings.papago.clientSecret && settings.papago.clientSecret.trim());
        }
        return true;
      };
      const add = (name) => {
        if (!name) return;
        if (chain.includes(name)) return;
        if (!this.engines[name]) return;
        if (!isConfigured(name)) return;
        chain.push(name);
      };

      if (options && options.engineOnly && options.engine) {
        add(options.engine);
        return chain;
      }

      let enabled =
        settings && Array.isArray(settings.enabledServices) ? settings.enabledServices : [];
      if (!enabled.length && settings && settings.engine && settings.engine !== "auto") {
        enabled = [settings.engine];
      }
      if (!enabled.length) enabled = ["google", "microsoft", "yandex"];
      enabled.forEach(add);
      return chain;
    }

    batchItemLimit() {
      const name = this.settings ? this.resolveEngine(this.settings, null) : null;
      const engine = name && this.engines[name];
      if (engine && typeof engine.batchLimits === "function") {
        const limits = engine.batchLimits(this.buildEngineOptions(name, {}));
        if (limits && limits.maxItems > 0) return limits.maxItems;
      }
      return (engine && engine.maxItemsPerRequest) || 25;
    }

    resolveEngine(settings, options) {
      const chain = this.resolveEngineChain(settings, options);
      return chain[0] || null;
    }

    isKnownTranslated(text, targetLanguage) {
      const bucket = this.knownOutputs.get(targetLanguage);
      if (!bucket) return false;
      return bucket.set.has(text);
    }

    rememberKnownTranslated(text, targetLanguage) {
      const normalized = this.normalizeText(this.restoreGlossaryText(text));
      if (!normalized) return;
      if (!this.knownOutputs.has(targetLanguage)) {
        this.knownOutputs.set(targetLanguage, { set: new Set(), queue: [] });
      }
      const bucket = this.knownOutputs.get(targetLanguage);
      if (bucket.set.has(normalized)) return;
      bucket.set.add(normalized);
      bucket.queue.push(normalized);
      while (bucket.queue.length > 6000) {
        const oldest = bucket.queue.shift();
        bucket.set.delete(oldest);
      }
    }

    isExpired(entry) {
      if (!entry) return true;
      if (!entry.expiresAt) return false;
      return entry.expiresAt <= Date.now();
    }

    _entryBytes(key, value, entry) {
      if (ROOT.CacheStore && typeof ROOT.CacheStore.entryBytes === "function") {
        return ROOT.CacheStore.entryBytes(key, value, entry);
      }
      return (String(key).length + String(value).length) * 2 + 48;
    }

    pruneSessionCache(force) {
      const now = Date.now();
      const overLimit = this.sessionBytes > this.SESSION_MAX_BYTES;
      if (!force && !overLimit && now - this._lastSessionSweep < 1000) return;
      this._lastSessionSweep = now;
      for (const [key, entry] of this.sessionCache) {
        if (now - entry.at > this.SESSION_TTL_MS || (entry.expiresAt && entry.expiresAt <= now)) {
          this.sessionBytes -= entry.bytes;
          this.sessionCache.delete(key);
        }
      }
      if (this.sessionBytes <= this.SESSION_MAX_BYTES) return;
      for (const [key, entry] of this.sessionCache) {
        if (this.sessionBytes <= this.SESSION_TARGET_BYTES) break;
        this.sessionBytes -= entry.bytes;
        this.sessionCache.delete(key);
      }
    }

    dropCachesForOtherLanguages(targetLanguage) {
      const lang = String(targetLanguage || "");
      if (!lang) return;
      this.cacheGeneration += 1;
      const matches = (key) => this._keyTargetLanguage(key) === lang;
      for (const [key, entry] of this.sessionCache) {
        if (!matches(key)) {
          this.sessionBytes -= entry.bytes;
          this.sessionCache.delete(key);
        }
      }
      this.memoryCache.clear();
      this.knownOutputs.clear();
      this.pendingPromotion.clear();
      if (this.settings?.cache?.enabled) {
        void this.sendCacheMessage({ type: "bte:cacheDropLanguages", targetLanguage: lang });
      }
    }

    lookupSessionCache(key) {
      if (!this.settings?.cache?.enabled) return undefined;
      const sessionEntry = this.sessionCache.get(key);
      if (sessionEntry === undefined) return undefined;
      const now = Date.now();
      if (
        (sessionEntry.expiresAt && sessionEntry.expiresAt <= now) ||
        now - sessionEntry.at > this.SESSION_TTL_MS
      ) {
        this.sessionBytes -= sessionEntry.bytes;
        this.sessionCache.delete(key);
        return undefined;
      }
      // Refresh Map order so eviction is least-recently-used rather than FIFO.
      this.sessionCache.delete(key);
      this.sessionCache.set(key, sessionEntry);
      this.promoteReusedCacheEntry(key, sessionEntry.value);
      return sessionEntry.value;
    }

    lookupMemoryCache(key) {
      if (!this.settings || !this.settings.cache || !this.settings.cache.enabled) return undefined;
      const memoryHit = this.memoryCache.get(key);
      if (memoryHit === undefined) return undefined;
      if (this.isExpired(memoryHit) || memoryHit.value == null) {
        this.memoryCache.delete(key);
        return undefined;
      }
      memoryHit.updatedAt = Date.now();
      memoryHit.hits = (memoryHit.hits || 0) + 1;
      const value = this.repairCachedCase(key, memoryHit);
      this.promoteReusedCacheEntry(key, value);
      return value;
    }

    lookupCache(key) {
      const sessionHit = this.lookupSessionCache(key);
      if (sessionHit !== undefined) return sessionHit;
      return this.lookupMemoryCache(key);
    }

    sendCacheMessage(payload, timeoutMs = 5000) {
      return new Promise((resolve) => {
        let settled = false;
        let timer = null;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(value);
        };
        timer = setTimeout(() => finish(null), timeoutMs);
        try {
          const runtime = globalThis.chrome && globalThis.chrome.runtime;
          if (!runtime || typeof runtime.sendMessage !== "function") {
            finish(null);
            return;
          }
          runtime.sendMessage(payload, (response) => {
            if (runtime.lastError) {
              finish(null);
              return;
            }
            finish(response || null);
          });
        } catch (_error) {
          finish(null);
        }
      });
    }

    async fetchPersistentEntries(keys) {
      const out = new Map();
      if (!keys.length || !this.settings?.cache?.enabled) return out;
      const unique = Array.from(new Set(keys));
      for (let offset = 0; offset < unique.length; offset += CACHE_GET_BATCH_SIZE) {
        const batch = unique.slice(offset, offset + CACHE_GET_BATCH_SIZE);
        const response = await this.sendCacheMessage({ type: "bte:cacheGet", keys: batch });
        if (!response || !response.ok || !response.entries) continue;
        for (const [key, raw] of Object.entries(response.entries)) {
          if (!raw || raw.value == null) continue;
          const entry = {
            value: raw.value,
            updatedAt: raw.updatedAt || 0,
            expiresAt: raw.expiresAt || 0,
            hits: raw.hits || 0,
          };
          if (this.isExpired(entry)) continue;
          out.set(key, entry);
        }
      }
      return out;
    }

    queueCachePut(key, value, ttlMs) {
      this.pendingCachePuts.set(key, { key, value, ttlMs });
      if (this.cachePutScheduled) return;
      this.cachePutScheduled = true;
      queueMicrotask(() => {
        this.cachePutScheduled = false;
        void this.flushCachePuts();
      });
    }

    flushCachePuts() {
      if (!this.pendingCachePuts.size) return Promise.resolve();
      const entries = Array.from(this.pendingCachePuts.values());
      this.pendingCachePuts.clear();
      const request = this.sendCacheMessage({ type: "bte:cachePut", entries })
        .catch(() => {})
        .finally(() => this.pendingPersistRequests.delete(request));
      this.pendingPersistRequests.add(request);
      return request;
    }

    repairCachedCase(key, entry) {
      const value = entry.value;
      if (value === NEGATIVE_CACHE_SENTINEL || !/[A-Z]{3}/.test(value)) return value;
      const fixed = this.repairShouting(this._keyText(key), value);
      if (fixed !== value) entry.value = fixed;
      return fixed;
    }

    markSeen(text) {
      const key = String(text || "");
      const prior = this.seenCounts.get(key);
      if (prior !== undefined) {
        const next = prior + 1;
        this.seenCounts.delete(key);
        this.seenCounts.set(key, next);
        return next;
      }
      if (this.seenCounts.size >= this.SEEN_COUNTS_MAX) {
        const oldest = this.seenCounts.keys().next().value;
        this.seenCounts.delete(oldest);
      }
      this.seenCounts.set(key, 1);
      return 1;
    }

    isWorthPersisting(sourceText, area) {
      const text = String(sourceText || "");
      if (!text) return false;
      const seen = this.markSeen(text);
      if (seen >= 2) return true;
      if (area === "captions") return true;
      return text.length <= this.IMPORTANT_MAX_LEN;
    }

    rememberPendingPromotion(key) {
      this.pendingPromotion.delete(key);
      if (this.pendingPromotion.size >= this.SEEN_COUNTS_MAX) {
        this.pendingPromotion.delete(this.pendingPromotion.values().next().value);
      }
      this.pendingPromotion.add(key);
    }

    promoteReusedCacheEntry(key, value) {
      if (!value || value === NEGATIVE_CACHE_SENTINEL) return;
      if (!this.settings?.cache?.enabled) return;
      if (!this.pendingPromotion.has(key)) return;
      const seen = this.markSeen(this._keyText(key));
      if (seen < 2) return;
      this.pendingPromotion.delete(key);
      // Repeated long comments/danmaku (or other text that missed the first-seen length
      // threshold) are promoted to persistent cache once reused locally.
      const ttlMs = this.settings.cache.ttlMs || 365 * 24 * 60 * 60 * 1000;
      this.queueCachePut(key, value, ttlMs);
    }

    _keyTargetLanguage(key) {
      const parsed =
        ROOT.CacheStore && typeof ROOT.CacheStore.parseCacheKey === "function"
          ? ROOT.CacheStore.parseCacheKey(key)
          : null;
      if (parsed) return parsed.targetLanguage;
      const parts = String(key).split("::");
      if (parts[0] === CACHE_KEY_VERSION && parts.length >= 5) return parts[3];
      return parts[2];
    }

    _keyText(key) {
      const parsed =
        ROOT.CacheStore && typeof ROOT.CacheStore.parseCacheKey === "function"
          ? ROOT.CacheStore.parseCacheKey(key)
          : null;
      if (parsed) return parsed.text;
      const parts = String(key).split("::");
      if (parts[0] === CACHE_KEY_VERSION && parts.length > 4) return parts.slice(4).join("::");
      return parts.length > 3 ? parts.slice(3).join("::") : "";
    }

    storeCache(key, value, ttlMsOverride, options) {
      if (value == null) {
        return;
      }
      if (!this.settings || !this.settings.cache || !this.settings.cache.enabled) {
        return;
      }
      const bytes = this._entryBytes(key, value);
      const priorSession = this.sessionCache.get(key);
      if (priorSession) {
        this.sessionBytes -= priorSession.bytes;
        this.sessionCache.delete(key);
      }
      const now = Date.now();
      const isNegative = value === NEGATIVE_CACHE_SENTINEL;
      this.sessionCache.set(key, {
        value,
        at: now,
        bytes,
        expiresAt: isNegative ? now + NEGATIVE_CACHE_TTL_MS : 0,
      });
      this.sessionBytes += bytes;
      this.pruneSessionCache();
      const ttlMs = Number.isFinite(ttlMsOverride)
        ? ttlMsOverride
        : this.settings?.cache?.ttlMs || 365 * 24 * 60 * 60 * 1000;
      this.memoryCache.set(key, {
        value,
        updatedAt: now,
        expiresAt: now + ttlMs,
        hits: 0,
      });
      const cacheEnabled = !!(this.settings && this.settings.cache && this.settings.cache.enabled);
      if (!cacheEnabled) return;
      if (!isNegative) {
        const area = options && options.area;
        if (!this.isWorthPersisting(this._keyText(key), area)) {
          this.rememberPendingPromotion(key);
          return;
        }
      }
      this.pendingPromotion.delete(key);
      this.queueCachePut(key, value, ttlMs);
    }

    storeNegativeCache(key) {
      this.storeCache(key, NEGATIVE_CACHE_SENTINEL, NEGATIVE_CACHE_TTL_MS);
    }

    flushPersist() {
      const flushed = this.flushCachePuts();
      const pending = this.pendingPersistRequests.size
        ? Promise.all(Array.from(this.pendingPersistRequests))
        : Promise.resolve();
      const backgroundFlush = this.sendCacheMessage({ type: "bte:cacheFlush" });
      return Promise.all([flushed, pending, backgroundFlush]);
    }

    settlePendingWork() {
      const droppedQueue = this.singleQueue.splice(0);
      droppedQueue.forEach((item) => {
        try {
          item.resolve(this.buildResult(null, null, false));
        } catch (_error) {
        }
      });
      const droppedDeferreds = Array.from(this.pendingDeferreds);
      this.pendingDeferreds.clear();
      droppedDeferreds.forEach((deferred) => {
        try {
          deferred.resolve(null);
        } catch (_error) {
        }
      });
    }

    invalidateGlossaryCaches() {
      this.cacheGeneration += 1;
      this.sessionCache.clear();
      this.sessionBytes = 0;
      this.memoryCache.clear();
      this.knownOutputs.clear();
      this.failureBackoff.clear();
      this.pendingPromotion.clear();
      this.pendingCachePuts.clear();
      this.cachePutScheduled = false;
    }

    async clearAllCaches() {
      this.cacheGeneration += 1;
      this.settlePendingWork();
      this.sessionCache.clear();
      this.sessionBytes = 0;
      this.memoryCache.clear();
      this.seenCounts.clear();
      this.pendingPromotion.clear();
      this.pendingCachePuts.clear();
      this.cachePutScheduled = false;
      this.pending.clear();
      this.knownOutputs.clear();
      this.failureBackoff.clear();
      if (this.pendingPersistRequests.size) {
        await Promise.allSettled(Array.from(this.pendingPersistRequests));
        this.pendingPersistRequests.clear();
      }
      if (this.singleQueueTimer) {
        clearTimeout(this.singleQueueTimer);
        this.singleQueueTimer = null;
      }
      await this.sendCacheMessage({ type: "bte:cacheClear" });
    }

    buildBatches(items, engine, options) {
      const limits =
        engine && typeof engine.batchLimits === "function"
          ? engine.batchLimits(options || {})
          : { maxItems: engine?.maxItemsPerRequest || 25, maxChars: engine?.maxCharsPerRequest || 4000 };
      const measure =
        engine && typeof engine.measureBatchUnit === "function"
          ? (text) => engine.measureBatchUnit(text, options || {})
          : (text) => String(text || "").length;
      if (typeof ROOT.buildPackedGroups === "function") {
        return ROOT.buildPackedGroups(items, limits, (item) => measure(item.text));
      }
      const maxItems = limits?.maxItems > 0 ? limits.maxItems : 25;
      const maxChars = limits?.maxChars > 0 ? limits.maxChars : 4000;
      const bins = [];
      items.forEach((item) => {
        const add = measure(item.text);
        let target = null;
        for (let i = 0; i < bins.length; i += 1) {
          const bin = bins[i];
          const chars = bin.reduce((sum, entry) => sum + measure(entry.text), 0);
          if (bin.length < maxItems && chars + add <= maxChars) {
            target = bin;
            break;
          }
        }
        if (!target) {
          target = [];
          bins.push(target);
        }
        target.push(item);
      });
      return bins;
    }

    buildEngineOptions(engineName, options) {
      const engineOptions = {
        sourceLanguage: options?.sourceLanguage || "auto",
        targetLanguage: options?.targetLanguage || "en",
        priority: options?.priority,
      };
      if (engineName === "deepl") {
        engineOptions.deeplApiKey = this.settings.deepl?.apiKey || "";
        engineOptions.endpointMode = this.settings.deepl?.endpointMode || "auto";
      } else if (engineName === "azure") {
        engineOptions.azureApiKey = this.settings.azure?.apiKey || "";
        engineOptions.azureRegion = this.settings.azure?.region || "";
      } else if (engineName === "baidu") {
        engineOptions.baiduAppid = this.settings.baidu?.appid || "";
        engineOptions.baiduSecret = this.settings.baidu?.secret || "";
        engineOptions.baiduPlan = this.settings.baidu?.plan || "standard";
      } else if (engineName === "youdao") {
        engineOptions.youdaoAppKey = this.settings.youdao?.appKey || "";
        engineOptions.youdaoAppSecret = this.settings.youdao?.appSecret || "";
      } else if (engineName === "papago") {
        engineOptions.papagoClientId = this.settings.papago?.clientId || "";
        engineOptions.papagoClientSecret = this.settings.papago?.clientSecret || "";
      }
      return engineOptions;
    }

    async callEngine(engineName, texts, options) {
      const engine = this.engines[engineName];
      if (!engine) {
        return new Array(texts.length).fill(null);
      }
      const engineOptions = this.buildEngineOptions(engineName, options);
      const output = await engine.translate(texts, engineOptions);
      if (!Array.isArray(output)) {
        return new Array(texts.length).fill(null);
      }
      return output;
    }

    async translateBatchWithFallback(engineChain, batchTexts, options) {
      const values = new Array(batchTexts.length).fill(null);
      const usedEngine = new Array(batchTexts.length).fill(null);
      let unresolved = batchTexts.map((_text, index) => index);
      let threw = false;
      let threwHard = false;
      let lastError = null;
      let lastErrorEngine = null;
      for (const engineName of engineChain) {
        if (!unresolved.length) break;
        const subsetTexts = unresolved.map((idx) => batchTexts[idx]);
        let subsetOut = new Array(subsetTexts.length).fill(null);
        let threwThisEngine = false;
        try {
          subsetOut = await this.callEngine(engineName, subsetTexts, { ...options, priority: options.priority });
          if (subsetOut.partialFailure) {
            // Some of this engine's requests failed: its nulls are errors, so hand them to the
            // next engine and keep them out of the negative cache.
            threw = true;
            threwThisEngine = true;
            const engine = this.engines[engineName];
            lastError = new Error((engine && engine.lastError) || "partial failure");
            lastError.status = 503;
            lastErrorEngine = engineName;
          }
        } catch (error) {
          threw = true;
          threwThisEngine = true;
          if (!(Number(error?.status) > 0)) threwHard = true;
          lastError = error;
          lastErrorEngine = engineName;
        }
        const nextUnresolved = [];
        let produced = 0;
        const requestFailed = threwThisEngine;
        let untranslatedCjkFailure = false;
        unresolved.forEach((originalIndex, subsetIndex) => {
          const translated = subsetOut[subsetIndex];
          const input = subsetTexts[subsetIndex];
          const outputHasCjk = !!translated && this.containsUntranslatedCjkOutput(translated, options.targetLanguage);
          const outputUnchangedCjk =
            outputHasCjk && this.normalizeText(translated) === this.normalizeText(input);
          if (translated && !outputUnchangedCjk) {
            produced += 1;
            values[originalIndex] = translated;
            usedEngine[originalIndex] = engineName;
            return;
          }
          if (
            requestFailed ||
            outputUnchangedCjk ||
            this.sourceRequiresTranslation(input, options.targetLanguage)
          ) {
            if (!requestFailed) untranslatedCjkFailure = true;
            nextUnresolved.push(originalIndex);
          }
        });
        if (untranslatedCjkFailure) {
          threw = true;
          threwThisEngine = true;
          const engine = this.engines[engineName];
          lastError = new Error((engine && engine.lastError) || "untranslated CJK output");
          lastError.status = 503;
          lastError.reason = "untranslated-cjk";
          lastErrorEngine = engineName;
        }
        unresolved = nextUnresolved;
        const engine = this.engines[engineName];
        // Engines that raise on every real failure (Google) return null only for text that needs
        // no translation, so asking the next engine about it would just waste a request.
        if (!threwThisEngine && engine && engine.reportsErrors) {
          unresolved = [];
          break;
        }
        if (!threwThisEngine && produced > 0) {
          unresolved = [];
          break;
        }
      }
      return { values, usedEngine, threw, threwHard, lastError, lastErrorEngine };
    }

    async runWithConcurrency(tasks, concurrency) {
      const output = new Array(tasks.length);
      let cursor = 0;
      const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
        while (true) {
          const index = cursor;
          cursor += 1;
          if (index >= tasks.length) break;
          output[index] = await tasks[index]();
        }
      });
      await Promise.allSettled(workers);
      return output;
    }

    optionCallbackId(fn) {
      if (typeof fn !== "function") return "";
      let id = this._optionCallbackIds.get(fn);
      if (!id) {
        this._optionCallbackSeq += 1;
        id = `cb${this._optionCallbackSeq}`;
        this._optionCallbackIds.set(fn, id);
      }
      return id;
    }

    buildPendingKey(cacheKey, options) {
      return `${cacheKey}\u0000${options?.titleCase ? "t" : "f"}`;
    }

    buildQueueSignature(options) {
      const payload = {
        targetLanguage: options?.targetLanguage || "",
        sourceLanguage: options?.sourceLanguage || "auto",
        area: options?.area || "page",
        engine: options?.engine || "",
        engineOnly: !!options?.engineOnly,
        skipDictionary: !!options?.skipDictionary,
        skipKnownTranslated: options?.skipKnownTranslated !== false,
        titleCase: !!options?.titleCase,
        priority: Number(options?.priority) || 0,
        cacheOnly: !!options?.cacheOnly,
        skipCacheLookup: !!options?.skipCacheLookup,
        onPartial: this.optionCallbackId(options?.onPartial),
      };
      return JSON.stringify(payload);
    }

    enqueueSingleTranslate(text, options) {
      return new Promise((resolve) => {
        this.singleQueue.push({ text, options: options || {}, resolve });
        if (this.singleQueueTimer) return;
        this.singleQueueTimer = setTimeout(() => {
          this.singleQueueTimer = null;
          this.flushSingleQueue().catch((error) => {
            console.warn("BTE single queue flush failed:", error);
          });
        }, this.singleQueueDelayMs);
      });
    }

    async flushSingleQueue() {
      if (!this.singleQueue.length) return;
      const queue = this.singleQueue.splice(0, this.singleQueue.length);
      const grouped = new Map();
      queue.forEach((item) => {
        const signature = this.buildQueueSignature(item.options);
        if (!grouped.has(signature)) {
          grouped.set(signature, { options: item.options, items: [] });
        }
        grouped.get(signature).items.push(item);
      });
      const groupEntries = Array.from(grouped.values());
      await Promise.all(
        groupEntries.map(async (group) => {
          try {
            const texts = group.items.map((item) => item.text);
            const results = await this.translateMany(texts, group.options);
            group.items.forEach((item, index) => {
              item.resolve(results[index] || this.buildResult(null, null, false));
            });
          } catch (error) {
            console.warn("BTE queue group translation failed:", error);
            group.items.forEach((item) => item.resolve(this.buildResult(null, null, false)));
          }
        })
      );
    }

    peekCached(text, options) {
      if (this.settings && this.settings.enabled === false) {
        return this.buildResult(null, null, false);
      }
      const raw = typeof text === "string" ? text : "";
      const normalizedRaw = this.normalizeText(raw);
      if (!normalizedRaw) return this.buildResult(null, null, false);
      const targetLanguage = this.resolveTargetLanguage(options && options.targetLanguage);
      const chatSlang = this.getChatSlangLine(normalizedRaw, targetLanguage, options);
      if (chatSlang) return this.buildResult(chatSlang, "local", false);
      const glossaryHit = this.getGlossaryExact(normalizedRaw, targetLanguage, options);
      if (glossaryHit) {
        this.rememberKnownTranslated(glossaryHit, targetLanguage);
        return this.buildResult(glossaryHit, "glossary", false);
      }
      const prep = this.preprocessInputTextInfo(normalizedRaw, targetLanguage);
      const prepared = prep.text;
      if (!prepared) return this.buildResult(null, null, false);
      if (prep.glossaryApplied) {
        const completed = this.completedGlossaryResult(prepared, normalizedRaw, options);
        if (completed) {
          this.rememberKnownTranslated(completed, targetLanguage);
          return this.buildResult(completed, "glossary", false);
        }
      }
      const countOnly = this.localAnswer(normalizedRaw, options && options.targetLanguage, options && options.area);
      if (countOnly) return this.buildResult(countOnly, "local", false);
      if (options?.skipKnownTranslated !== false && this.isKnownTranslated(normalizedRaw, targetLanguage)) {
        return this.buildResult(null, null, false);
      }
      const normalizedDict = this.getDictionaryAnswer(normalizedRaw, prepared, options);
      if (normalizedDict) {
        this.rememberKnownTranslated(normalizedDict, targetLanguage);
        return this.buildResult(normalizedDict, "dict", false);
      }
      const name = this.officialName(normalizedRaw);
      if (name) {
        this.rememberKnownTranslated(name, targetLanguage);
        return this.buildResult(name, "names", false);
      }
      if (!this.ready || !this.settings) return this.buildResult(null, null, false);
      const sourceLanguage = (options && options.sourceLanguage) || "auto";
      const chain = this.resolveEngineChain(this.settings, options);
      if (!chain.length) return this.buildResult(null, null, false);
      for (let chainIndex = 0; chainIndex < chain.length; chainIndex += 1) {
        const engineName = chain[chainIndex];
        const key = this.buildKey(engineName, sourceLanguage, targetLanguage, prepared);
        let cached = chainIndex === 0 ? this.lookupCache(key) : this.lookupSessionCache(key);
        if (cached === undefined && chainIndex > 0) cached = this.lookupMemoryCache(key);
        if (cached === NEGATIVE_CACHE_SENTINEL) {
          if (chainIndex === 0) return this.buildResult(null, engineName, true);
          continue;
        }
        if (cached !== undefined) {
          const value = this.applyCachedTitleCase(cached, options);
          if (value) this.rememberKnownTranslated(value, targetLanguage);
          return this.buildResult(value, engineName, true);
        }
      }
      return this.buildResult(null, null, false);
    }

    async translate(text, options) {
      await this.initialize();
      return this.enqueueSingleTranslate(text, options);
    }

    isSubFrame() {
      try {
        return window.top !== window.self;
      } catch (_error) {
        return true;
      }
    }

    async translateMany(texts, options) {
      await this.initialize();
      const settings = this.settings;
      const targetLanguage =
        (options && options.targetLanguage) ||
        settings.targetLanguage ||
        (window.languageManager && window.languageManager.getCurrentLanguage
          ? window.languageManager.getCurrentLanguage()
          : "en");
      const sourceLanguage = (options && options.sourceLanguage) || "auto";
      const engineChain = this.resolveEngineChain(settings, options);
      const primaryEngine = engineChain[0] || null;
      const results = new Array(texts.length).fill(null).map(() => this.buildResult(null, null, false));
      if (!settings.enabled) {
        return results;
      }
      const cacheGeneration = this.cacheGeneration;
      const isStaleGeneration = () => this.cacheGeneration !== cacheGeneration;

      const waits = [];
      const newItemsByKey = new Map();
      const cacheCandidates = [];
      for (let index = 0; index < texts.length; index += 1) {
        const raw = typeof texts[index] === "string" ? texts[index] : "";
        const normalizedRaw = this.normalizeText(raw);
        if (!normalizedRaw) continue;
        const chatSlang = this.getChatSlangLine(normalizedRaw, targetLanguage, options);
        if (chatSlang) {
          results[index] = this.buildResult(chatSlang, "local", false);
          if (typeof options?.onPartial === "function") {
            this.emitPartial(options, { source: normalizedRaw, translation: chatSlang, engine: "local" });
          }
          continue;
        }
        const glossaryHit = this.getGlossaryExact(normalizedRaw, targetLanguage, options);
        if (glossaryHit) {
          results[index] = this.buildResult(glossaryHit, "glossary", false);
          this.rememberKnownTranslated(glossaryHit, targetLanguage);
          if (typeof options?.onPartial === "function") {
            this.emitPartial(options, { source: normalizedRaw, translation: glossaryHit, engine: "glossary" });
          }
          continue;
        }
        const prep = this.preprocessInputTextInfo(normalizedRaw, targetLanguage);
        const prepared = prep.text;
        if (!prepared) continue;
        if (prep.glossaryApplied) {
          const completed = this.completedGlossaryResult(prepared, normalizedRaw, options);
          if (completed) {
            results[index] = this.buildResult(completed, "glossary", false);
            this.rememberKnownTranslated(completed, targetLanguage);
            if (typeof options?.onPartial === "function") {
              this.emitPartial(options, { source: normalizedRaw, translation: completed, engine: "glossary" });
            }
            continue;
          }
        }
        const countOnly = this.localAnswer(normalizedRaw, options && options.targetLanguage, options && options.area);
        if (countOnly) {
          results[index] = this.buildResult(countOnly, "local", false);
          if (typeof options?.onPartial === "function") {
            this.emitPartial(options, { source: normalizedRaw, translation: countOnly, engine: "local" });
          }
          continue;
        }
        if ((options && options.skipKnownTranslated !== false) && this.isKnownTranslated(normalizedRaw, targetLanguage)) {
          continue;
        }
        const normalizedDict = this.getDictionaryAnswer(normalizedRaw, prepared, options);
        if (normalizedDict) {
          results[index] = this.buildResult(normalizedDict, "dict", false);
          this.rememberKnownTranslated(normalizedDict, targetLanguage);
          if (typeof options?.onPartial === "function") {
            this.emitPartial(options, {
              source: normalizedRaw,
              translation: normalizedDict,
              engine: "dict",
            });
          }
          continue;
        }
        const name = this.officialName(normalizedRaw);
        if (name) {
          results[index] = this.buildResult(name, "names", false);
          this.rememberKnownTranslated(name, targetLanguage);
          if (typeof options?.onPartial === "function") this.emitPartial(options, { source: normalizedRaw, translation: name, engine: "names" });
          continue;
        }
        if (!primaryEngine) continue;
        const primaryKey = this.buildKey(primaryEngine, sourceLanguage, targetLanguage, prepared);
        if (options?.skipCacheLookup || settings.cache?.enabled === false) {
          cacheCandidates.push({ index, normalizedRaw, prepared, primaryKey, skipCache: true });
          continue;
        }
        const syncPrimary = this.lookupCache(primaryKey);
        if (syncPrimary === NEGATIVE_CACHE_SENTINEL) {
          if (options?.cacheOnly) results[index] = this.buildResult(null, primaryEngine, true);
          continue;
        }
        if (syncPrimary !== undefined) {
          const value = this.applyCachedTitleCase(syncPrimary, options);
          results[index] = this.buildResult(value, primaryEngine, true);
          if (value) this.rememberKnownTranslated(value, targetLanguage);
          if (value && typeof options?.onPartial === "function") {
            this.emitPartial(options, {
              source: normalizedRaw,
              translation: value,
              engine: primaryEngine,
            });
          }
          continue;
        }
        cacheCandidates.push({ index, normalizedRaw, prepared, primaryKey });
      }

      if (cacheCandidates.length) {
        const requestedKeys = new Set();
        for (const candidate of cacheCandidates) {
          if (candidate.skipCache) continue;
          for (const engineName of engineChain) {
            requestedKeys.add(
              this.buildKey(engineName, sourceLanguage, targetLanguage, candidate.prepared)
            );
          }
        }
        const persistentHits = requestedKeys.size
          ? await this.fetchPersistentEntries(Array.from(requestedKeys))
          : new Map();
        for (const candidate of cacheCandidates) {
          if (isStaleGeneration()) break;
          const { index, normalizedRaw, prepared, primaryKey } = candidate;
          let cacheHit = false;
          if (!candidate.skipCache) {
          for (let chainIndex = 0; chainIndex < engineChain.length; chainIndex += 1) {
            const engineName = engineChain[chainIndex];
            const key =
              chainIndex === 0
                ? primaryKey
                : this.buildKey(engineName, sourceLanguage, targetLanguage, prepared);
            let cached;
            if (chainIndex === 0) {
              const backgroundEntry = persistentHits.get(key);
              if (backgroundEntry) {
                this.memoryCache.set(key, backgroundEntry);
                cached = this.repairCachedCase(key, backgroundEntry);
              }
            } else {
              cached = this.lookupSessionCache(key);
              if (cached === undefined) cached = this.lookupMemoryCache(key);
              if (cached === undefined) {
                const backgroundEntry = persistentHits.get(key);
                if (backgroundEntry) {
                  this.memoryCache.set(key, backgroundEntry);
                  cached = this.repairCachedCase(key, backgroundEntry);
                }
              }
            }
            if (cached === NEGATIVE_CACHE_SENTINEL) {
              if (chainIndex === 0) {
                if (options?.cacheOnly) results[index] = this.buildResult(null, engineName, true);
                cacheHit = true;
                break;
              }
              continue;
            }
            if (cached !== undefined) {
              const value = this.applyCachedTitleCase(cached, options);
              results[index] = this.buildResult(value, engineName, true);
              if (value) this.rememberKnownTranslated(value, targetLanguage);
              if (value && typeof options?.onPartial === "function") {
                this.emitPartial(options, {
                  source: normalizedRaw,
                  translation: value,
                  engine: engineName,
                });
              }
              cacheHit = true;
              break;
            }
          }
          }
          if (cacheHit) continue;
          if (this.isBackingOff(primaryKey)) continue;
          const pendingKey = this.buildPendingKey(primaryKey, options);
          if (this.pending.has(pendingKey)) {
            if (options?.cacheOnly) continue;
            waits.push(
              this.pending.get(pendingKey).then((entry) => {
                const value = entry && typeof entry === "object" && "value" in entry ? entry.value : entry;
                const engine = entry && entry.engine ? entry.engine : primaryEngine;
                results[index] = this.buildResult(value, engine, false);
                if (value) this.rememberKnownTranslated(value, targetLanguage);
              })
            );
            continue;
          }
          if (!newItemsByKey.has(pendingKey)) {
            newItemsByKey.set(pendingKey, {
              key: primaryKey,
              pendingKey,
              text: prepared,
              source: normalizedRaw,
              indexes: [],
            });
          }
          newItemsByKey.get(pendingKey).indexes.push(index);
        }
      }

      if (isStaleGeneration()) {
        if (waits.length) await Promise.allSettled(waits);
        return results;
      }
      if (options?.cacheOnly) return results;

      if (!primaryEngine || newItemsByKey.size === 0) {
        if (waits.length) {
          await Promise.all(waits);
        }
        return results;
      }

      const newItems = Array.from(newItemsByKey.values());
      const deferredByKey = new Map();
      newItems.forEach((item) => {
        const deferred = createDeferred();
        this.pendingDeferreds.add(deferred);
        const wrapped = deferred.promise.finally(() => {
          if (this.pending.get(item.pendingKey) === wrapped) this.pending.delete(item.pendingKey);
          this.pendingDeferreds.delete(deferred);
        });
        this.pending.set(item.pendingKey, wrapped);
        deferredByKey.set(item.pendingKey, deferred);
        item.indexes.forEach((index) => {
          waits.push(
            wrapped.then((entry) => {
              const value = entry && typeof entry === "object" && "value" in entry ? entry.value : entry;
              const engine = entry && entry.engine ? entry.engine : primaryEngine;
              results[index] = this.buildResult(value, engine, false);
              if (value) this.rememberKnownTranslated(value, targetLanguage);
            })
          );
        });
      });

      const engine = this.engines[primaryEngine];
      const batchOptions = this.buildEngineOptions(primaryEngine, {
        targetLanguage,
        sourceLanguage,
        priority: options?.priority,
      });
      let batches;
      try {
        batches = this.buildBatches(newItems, engine, batchOptions);
      } catch (error) {
        newItems.forEach((item) => {
          const deferred = deferredByKey.get(item.pendingKey);
          if (deferred) deferred.resolve({ value: null, engine: primaryEngine });
        });
        if (waits.length) await Promise.allSettled(waits);
        throw error;
      }
      const tasks = batches.map((batch) => async () => {
        const resolvedKeys = new Set();
        try {
        const batchTexts = batch.map((item) => item.text);
        let translatedBatch = new Array(batch.length).fill(null);
        let usedEngineBatch = new Array(batch.length).fill(primaryEngine);
        let batchThrew = false;
        let batchThrewHard = false;
        let batchError = null;
        let batchErrorEngine = null;
        try {
          const t0 = Date.now();
          const fallbackOutput = await this.translateBatchWithFallback(engineChain, batchTexts, {
            targetLanguage,
            sourceLanguage,
            priority: options?.priority,
          });
          this._recordBatchDuration(Date.now() - t0);
          translatedBatch = fallbackOutput.values;
          usedEngineBatch = fallbackOutput.usedEngine;
          batchThrew = fallbackOutput.threw;
          batchThrewHard = fallbackOutput.threwHard;
          batchError = fallbackOutput.lastError;
          batchErrorEngine = fallbackOutput.lastErrorEngine;
        } catch (error) {
          batchThrew = true;
          batchThrewHard = true;
          batchError = error;
        }
        const tokenRetryFailed = new Array(batch.length).fill(false);
        const retryRequests = [];
        for (let index = 0; index < batch.length; index += 1) {
          const raw = translatedBatch[index];
          if (typeof raw !== "string" || !raw) continue;
          if (!this.hasMissingGlossaryTokens(batch[index].text, raw)) continue;
          const directText = this.restoreGlossaryText(batch[index].text);
          if (!directText || directText === batch[index].text) {
            translatedBatch[index] = null;
            tokenRetryFailed[index] = true;
            continue;
          }
          retryRequests.push({ index, text: directText });
        }
        let retryThrew = false;
        let retryThrewHard = false;
        let retryError = null;
        let retryErrorEngine = null;
        if (retryRequests.length) {
          const retry = await this.translateBatchWithFallback(
            engineChain,
            retryRequests.map((request) => request.text),
            {
              targetLanguage,
              sourceLanguage,
              priority: options?.priority,
            }
          );
          retryRequests.forEach((request, retryIndex) => {
            const value = retry.values[retryIndex];
            if (value) {
              translatedBatch[request.index] = value;
              usedEngineBatch[request.index] = retry.usedEngine[retryIndex] || primaryEngine;
            } else {
              translatedBatch[request.index] = null;
              tokenRetryFailed[request.index] = true;
            }
          });
          if (retry.threw) {
            retryThrew = true;
            retryThrewHard = !!retry.threwHard;
            retryError = retry.lastError || null;
            retryErrorEngine = retry.lastErrorEngine || null;
          }
        }
        const anyTranslated = translatedBatch.some(Boolean);
        const threwAny = batchThrew || retryThrew;
        const threwHardAny = batchThrewHard || retryThrewHard;
        const errorAny = retryError || batchError;
        const errorEngineAny = retryErrorEngine || batchErrorEngine;
        this._recordEngineStatus(primaryEngine, usedEngineBatch, anyTranslated, threwAny);
        if (anyTranslated) {
          this._failStreak = 0;
          this.notifyStatus(threwAny && !threwHardAny ? "busy" : "ok");
        } else if (threwHardAny) {
          this._failStreak += 1;
          if (this._failStreak >= this._statusErrorThreshold) {
            this.notifyStatus("error");
          }
        } else if (threwAny) {
          this.notifyStatus("busy");
        }
        if (!anyTranslated && threwAny && errorAny) {
          this._warnEngineThrottled(errorEngineAny || "translation", errorAny);
        }
        const shoutedBatch = this.batchShouted(translatedBatch, batch);
        batch.forEach((item, index) => {
          const pendingKey = item.pendingKey || item.key;
          const deferred = deferredByKey.get(pendingKey);
          try {
            const usedEngine = usedEngineBatch[index] || primaryEngine;
            if (isStaleGeneration()) {
              if (deferred) {
                resolvedKeys.add(pendingKey);
                deferred.resolve({ value: null, engine: usedEngine });
              }
              return;
            }
            let raw = tokenRetryFailed[index] ? null : translatedBatch[index];
            if (shoutedBatch && typeof raw === "string") raw = this.repairShouting(item.text, raw, true);
            const normalized = this.postprocessTranslationText(raw, item.text, options);
            if (normalized) {
              let cacheValue = normalized;
              if (options?.titleCase) {
                const canonical = this.postprocessTranslationText(raw, item.text, {
                  ...options,
                  titleCase: false,
                });
                if (canonical !== null) cacheValue = canonical;
              }
              const cacheKey =
                usedEngine === primaryEngine
                  ? item.key
                  : this.buildKey(usedEngine, sourceLanguage, targetLanguage, item.text);
              this.storeCache(cacheKey, cacheValue, undefined, { area: options && options.area });
              this.failureBackoff.delete(item.key);
            } else if (tokenRetryFailed[index]) {
              this.noteFailure(item.key);
            } else if (!batchThrew) {
              this.storeNegativeCache(item.key);
            } else {
              this.noteFailure(item.key);
            }
            if (normalized && typeof options?.onPartial === "function") {
              this.emitPartial(options, {
                source: item.source || item.text,
                translation: normalized,
                engine: usedEngine,
              });
            }
            if (deferred) {
              resolvedKeys.add(pendingKey);
              deferred.resolve({
                value: normalized,
                engine: usedEngine,
              });
            }
          } catch (error) {
            console.warn("BTE batch item processing failed:", error);
            if (deferred && !resolvedKeys.has(pendingKey)) {
              resolvedKeys.add(pendingKey);
              deferred.resolve({ value: null, engine: usedEngineBatch[index] || primaryEngine });
            }
          }
        });
        } catch (error) {
          console.warn("BTE batch translation failed:", error);
        } finally {
          batch.forEach((item) => {
            const pendingKey = item.pendingKey || item.key;
            if (resolvedKeys.has(pendingKey)) return;
            resolvedKeys.add(pendingKey);
            const deferred = deferredByKey.get(pendingKey);
            if (deferred) deferred.resolve({ value: null, engine: primaryEngine });
          });
        }
      });
      const concurrency = this.batchConcurrencyFor(primaryEngine, engine);
      await this.runWithConcurrency(tasks, concurrency);
      this._adaptConcurrency();

      if (waits.length) {
        await Promise.all(waits);
      }
      return results;
    }

    batchConcurrencyFor(_engineName, engine) {
      const base =
        engine && engine.baseMaxConcurrent > 0
          ? engine.baseMaxConcurrent
          : engine && engine.maxConcurrent > 0
            ? engine.maxConcurrent
            : this.maxConcurrentBatches;
      return Math.max(1, Math.min(this.maxConcurrentBatches, base));
    }

    _recordBatchDuration(ms) {
      this._batchDurationSamples.push(ms);
      if (this._batchDurationSamples.length > 10) {
        this._batchDurationSamples.shift();
      }
    }

    _adaptConcurrency() {
      const samples = this._batchDurationSamples;
      if (samples.length < 3) return;
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      if (avg < 400 && this.maxConcurrentBatches < 6) {
        this.maxConcurrentBatches = Math.min(6, this.maxConcurrentBatches + 1);
      } else if (avg > 1200 && this.maxConcurrentBatches > 1) {
        this.maxConcurrentBatches = Math.max(1, this.maxConcurrentBatches - 1);
      }
    }
  }

  ROOT.TranslationManager = TranslationManager;
})();
