(function () {
  const ROOT = (window.BTE = window.BTE || {});

  let settingsManager = null;
  let translationManager = null;
  let domTranslator = null;
  let captionManager = null;
  let routePoll = null;
  let routeChangeDebounceTimer = null;
  let currentSettings = null;
  let initialized = false;
  let lastUrl = location.href;
  let lastAppliedSignature = "";
  let corePromise = null;
  let settingsUnsubscribe = null;
  let runtimeMessageListener = null;
  let contextWatchTimer = null;
  let initRetryTimer = null;
  let lifecycleController = null;
  let applySettingsChain = Promise.resolve();
  let disposed = false;
  const instanceId = `${Date.now()}-${Math.random()}`;

  function isSupportedHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return (
      host === "bilibili.com" ||
      host.endsWith(".bilibili.com") ||
      host === "biligame.com" ||
      host.endsWith(".biligame.com")
    );
  }

  function shouldActivateHere() {
    if (isSupportedHost(location.hostname)) return true;
    if (window.top === window.self) return false;
    const ref = String(document.referrer || "");
    return /https?:\/\/([^/]*\.)?(?:bilibili|biligame)\.com(\/|$)/i.test(ref);
  }

  function ensureLanguageManagerFallback() {
    if (window.languageManager) return;
    window.languageManager = {
      currentLanguage: "en",
      getCurrentLanguage() {
        return this.currentLanguage;
      },
      switchLanguage(lang) {
        this.currentLanguage = lang;
        return true;
      },
      getTranslation(text) {
        const dict = window[`${this.currentLanguage}Dictionary`] || {};
        return dict[text] ?? dict[text.toLowerCase()] ?? null;
      },
    };
  }

  const TOAST_TEXT = {
    en: { offline: "You are offline", error: "Translation unavailable", on: "Translation on", off: "Translation off" },
    fr: { offline: "Vous êtes hors ligne", error: "Traduction indisponible", on: "Traduction activée", off: "Traduction désactivée" },
    ja: { offline: "オフラインです", error: "翻訳を利用できません", on: "翻訳オン", off: "翻訳オフ" },
    ru: { offline: "Нет подключения к сети", error: "Перевод недоступен", on: "Перевод включён", off: "Перевод выключен" },
    vi: { offline: "Bạn đang ngoại tuyến", error: "Không thể dịch", on: "Đã bật dịch", off: "Đã tắt dịch" },
    id: { offline: "Anda sedang offline", error: "Terjemahan tidak tersedia", on: "Terjemahan aktif", off: "Terjemahan nonaktif" },
    ko: { offline: "오프라인 상태입니다", error: "번역을 사용할 수 없음", on: "번역 켜짐", off: "번역 꺼짐" },
    th: { offline: "คุณออฟไลน์อยู่", error: "ไม่สามารถแปลได้", on: "เปิดการแปลแล้ว", off: "ปิดการแปลแล้ว" },
    pt: { offline: "Você está offline", error: "Tradução indisponível", on: "Tradução ativada", off: "Tradução desativada" },
    es: { offline: "Sin conexión", error: "Traducción no disponible", on: "Traducción activada", off: "Traducción desactivada" },
  };
  function toastText(key) {
    const lang = (currentSettings && currentSettings.targetLanguage) || "en";
    return (TOAST_TEXT[lang] || TOAST_TEXT.en)[key] || TOAST_TEXT.en[key];
  }

  class StatusIndicator {
    constructor() {
      this.el = null;
      this.labelEl = null;
      this.iconEl = null;
      this.state = "ok";
      this.hideTimer = null;
    }

    ensureEl() {
      if (this.el && this.el.isConnected) return this.el;
      const el = document.createElement("div");
      el.setAttribute("data-bte-owned", "1");
      el.setAttribute("role", "status");
      el.style.cssText = [
        "position:fixed", "left:16px", "bottom:16px", "z-index:2147483647",
        "display:flex", "align-items:center", "gap:7px",
        "padding:7px 11px", "border-radius:8px",
        "background:#23262e", "color:#c9ced9",
        "font:500 12px/1.2 'Segoe UI',system-ui,sans-serif",
        "border:1px solid rgba(255,255,255,0.09)",
        "box-shadow:0 4px 14px rgba(0,0,0,0.3)",
        "pointer-events:none", "opacity:0", "transform:translateY(6px)",
        "transition:opacity .2s ease, transform .2s ease",
      ].join(";");
      const icon = document.createElement("span");
      icon.style.cssText = "display:inline-flex;flex:0 0 auto;color:#8a90a0;";
      const label = document.createElement("span");
      el.appendChild(icon);
      el.appendChild(label);
      (document.body || document.documentElement).appendChild(el);
      this.el = el;
      this.labelEl = label;
      this.iconEl = icon;
      return el;
    }

    setVariant(kind) {
      if (!this.iconEl) return;
      if (kind === "info") {
        this.iconEl.style.color = "#8fa6ff";
        this.iconEl.innerHTML =
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h9M8.5 3v2M11 5c-1 4-3.5 7-7 9M6 9c1.5 2.2 3.5 4 6 5"/><path d="M13 21l4-9 4 9M14.5 18h5"/></svg>';
        if (this.el) this.el.style.borderColor = "rgba(143,166,255,0.35)";
        return;
      }
      this.iconEl.style.color = "#e0708f";
      this.iconEl.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l22 22"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.9 15.9 0 0 1 4.7-2.88"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>';
      if (this.el) this.el.style.borderColor = "rgba(224,112,143,0.4)";
    }

    show(text, kind) {
      const el = this.ensureEl();
      this.setVariant(kind);
      if (this.labelEl && text) this.labelEl.textContent = text;
      requestAnimationFrame(() => {
        el.style.opacity = "1";
        el.style.transform = "translateY(0)";
      });
    }

    hide() {
      if (!this.el) return;
      this.el.style.opacity = "0";
      this.el.style.transform = "translateY(6px)";
    }

    render() {
      if (this.state === "offline") {
        this.show(toastText("offline"));
      } else if (this.state === "error") {
        this.show(toastText("error"));
      } else {
        this.hide();
      }
    }

    // Brief notice only: the browser's "offline" flag often flickers (sleep, Wi-Fi switch) and
    // lines that could not be translated are retried as soon as it is back.
    setOffline(off) {
      if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
      if (off) {
        this.state = "offline";
        this.render();
        this.hideTimer = setTimeout(() => { this.state = "ok"; this.render(); }, 4000);
      } else if (this.state === "offline") {
        this.state = "ok";
        this.render();
      }
    }

    flash(text) {
      if (this.state === "offline" || this.state === "error") return;
      if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
      this.show(text, "info");
      this.hideTimer = setTimeout(() => this.hide(), 1600);
    }

    update(status) {
      if (this.state === "offline") return;
      if (status === "busy") return;
      if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
      if (status === "error") {
        this.state = "error";
        this.render();
        this.hideTimer = setTimeout(() => { this.state = "ok"; this.render(); }, 8000);
      } else if (this.state === "error") {
        this.state = "ok";
        this.hideTimer = setTimeout(() => this.render(), 600);
      }
    }

    destroy() {
      if (this.hideTimer) {
        clearTimeout(this.hideTimer);
        this.hideTimer = null;
      }
      if (this.el) {
        this.el.remove();
        this.el = null;
      }
      this.labelEl = null;
      this.iconEl = null;
    }
  }

  function applyLanguage(settings) {
    if (!window.languageManager || typeof window.languageManager.switchLanguage !== "function") {
      return;
    }
    const lang = settings?.targetLanguage || "en";
    if (window.languageManager.getCurrentLanguage?.() !== lang) {
      window.languageManager.switchLanguage(lang);
    }
  }

  let statusIndicator = null;
  let lastEnabled = null;

  function withGlossaryRevision(settings) {
    const revision = ROOT.Glossary ? ROOT.Glossary.revision : "";
    return { ...settings, glossaryRevision: revision };
  }

  async function applySettingsNow(settings) {
    if (disposed || !settings) return;
    const glossaryChanged = ROOT.Glossary ? await ROOT.Glossary.loadConfigured(settings) : false;
    if (disposed) return;
    const effective = withGlossaryRevision(settings);
    const wasEnabled = lastEnabled;
    lastEnabled = !!effective.enabled;
    currentSettings = effective;
    if (statusIndicator && wasEnabled !== null && wasEnabled !== lastEnabled) {
      statusIndicator.flash(toastText(lastEnabled ? "on" : "off"));
    }
    applyLanguage(effective);
    const signature = JSON.stringify(effective);
    if (signature === lastAppliedSignature && !glossaryChanged) return;
    lastAppliedSignature = signature;
    if (glossaryChanged) translationManager?.invalidateGlossaryCaches();
    if (!effective.enabled) {
      domTranslator?.stop({ restore: true });
      captionManager?.stop({ restore: true });
      return;
    }
    domTranslator?.updateSettings(effective);
    captionManager?.updateSettings(effective);
    if (glossaryChanged && domTranslator?.running) domTranslator.queueFullRescan();
  }

  function applySettings(settings) {
    const next = applySettingsChain.catch(() => {}).then(() => applySettingsNow(settings));
    applySettingsChain = next.catch(() => {});
    return next;
  }

  // Back from the background, offline or the back/forward cache: retry what failed and look again.
  function catchUp() {
    if (disposed || !currentSettings?.enabled) return;
    try { translationManager?.failureBackoff?.clear(); } catch (_error) {}
    try { domTranslator?.running && domTranslator.queueFullRescan(); } catch (_error) {}
    try { captionManager?.running && captionManager.prefetchCurrentVideo(false).catch(() => {}); } catch (_error) {}
  }

  async function clearCaches() {
    if (translationManager) {
      await translationManager.clearAllCaches();
    } else if (settingsManager) {
      await settingsManager.clearPersistentCache();
    }
  }

  function handleRouteChange() {
    if (disposed || !currentSettings?.enabled) return;
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    const settings = withGlossaryRevision(settingsManager.getSettings());
    currentSettings = settings;
    applyLanguage(settings);
    if (domTranslator && !domTranslator.running) {
      domTranslator.updateSettings(settings);
    }
    captionManager?.updateSettings(settings);
  }

  function scheduleRouteChange() {
    if (routeChangeDebounceTimer) clearTimeout(routeChangeDebounceTimer);
    routeChangeDebounceTimer = setTimeout(() => {
      routeChangeDebounceTimer = null;
      handleRouteChange();
    }, 50);
  }

  function patchHistoryNavigate() {
    const patchVersion = 2;
    if (history.pushState?.__bte_patched === patchVersion) return;
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const result = origPush.apply(this, args);
      window.dispatchEvent(new CustomEvent("bte:historychange"));
      return result;
    };
    history.pushState.__bte_patched = patchVersion;
    history.replaceState = function (...args) {
      const result = origReplace.apply(this, args);
      window.dispatchEvent(new CustomEvent("bte:historychange"));
      return result;
    };
    history.replaceState.__bte_patched = patchVersion;
  }

  function startRoutePolling() {
    patchHistoryNavigate();
    const listenerOptions = lifecycleController ? { signal: lifecycleController.signal } : undefined;
    try {
      if (window.navigation && typeof window.navigation.addEventListener === "function") {
        window.navigation.addEventListener("navigatesuccess", scheduleRouteChange, listenerOptions);
      }
    } catch (_error) {
    }
    window.addEventListener("bte:historychange", scheduleRouteChange, listenerOptions);
    window.addEventListener("popstate", scheduleRouteChange, listenerOptions);
    if (routePoll) clearInterval(routePoll);
    routePoll = setInterval(handleRouteChange, 1000);
  }

  function registerRuntimeHandlers() {
    if (!chrome?.runtime?.onMessage || runtimeMessageListener) return;
    const runtimeHandler = (msg, _sender, sendResponse) => {
      const respond = (payload) => {
        try {
          sendResponse(payload);
        } catch (_error) {
        }
      };
      const publicSettings = (settings) =>
        settings && settingsManager && typeof settingsManager.stripCredentialFields === "function"
          ? settingsManager.stripCredentialFields(settings)
          : settings;

      if (msg?.type === "bte:updateSettings" || msg?.action === "bte:updateSettings") {
        settingsManager
          .update(msg.payload || {})
          .then((settings) => applySettings(settings).then(() => settings))
          .then((settings) => respond({ success: true, settings: publicSettings(settings) }))
          .catch((error) => respond({ success: false, error: String(error) }));
        return true;
      }

      if (msg?.type === "bte:clearCache" || msg?.action === "bte:clearCache") {
        clearCaches()
          .then(() => respond({ success: true }))
          .catch((error) => respond({ success: false, error: String(error) }));
        return true;
      }

      if (msg?.action === "switchLanguage" && msg.language) {
        settingsManager
          .update({ targetLanguage: msg.language })
          .then((settings) => applySettings(settings).then(() => settings))
          .then((settings) => respond({ success: true, settings: publicSettings(settings) }))
          .catch((error) => respond({ success: false, error: String(error) }));
        return true;
      }

      if (
        msg?.type === "toggleTranslation" ||
        msg?.action === "toggleTranslation" ||
        msg?.action === "setEnabled"
      ) {
        settingsManager
          .update({ enabled: !!msg.enabled })
          .then((settings) => applySettings(settings).then(() => settings))
          .then((settings) => respond({ success: true, settings: publicSettings(settings) }))
          .catch((error) => respond({ success: false, error: String(error) }));
        return true;
      }

      if (msg?.type === "bte:getSettings") {
        respond({ success: true, settings: publicSettings(settingsManager?.getSettings() || null) });
      }

      if (msg?.type === "bte:getEngineStatus") {
        const status = translationManager?.getEngineStatus?.() || null;
        // Content scripts run in every frame. Let only frames that actually translated something
        // answer, so an idle iframe cannot reply first with an empty status.
        if ((status && status.at > 0) || window.top === window.self) {
          if (status && status.at > 0) {
            respond({ success: true, status });
          } else {
            // Top frame with nothing to report: answer late so a busier frame can win.
            setTimeout(() => respond({ success: true, status }), 150);
            return true;
          }
        }
      }

      return false;
    };
    runtimeMessageListener = runtimeHandler;
    chrome.runtime.onMessage.addListener(runtimeHandler);
  }

  function ensureCore() {
    if (corePromise) return corePromise;
    corePromise = (async () => {
      if (!settingsManager) {
        ensureLanguageManagerFallback();
        const manager = new ROOT.SettingsManager();
        const settings = await manager.initialize();
        settingsManager = manager;
        currentSettings = settings;
        applyLanguage(currentSettings);
      }
      if (!translationManager) {
        const manager = new ROOT.TranslationManager(settingsManager);
        await manager.initialize();
        translationManager = manager;
      }
      if (!captionManager) {
        const manager = new ROOT.CaptionManager(translationManager, settingsManager);
        await manager.initialize();
        captionManager = manager;
      }
    })().catch((error) => {
      corePromise = null;
      throw error;
    });
    return corePromise;
  }

  async function primeCaptions() {
    if (disposed || !shouldActivateHere()) return;
    try {
      await ensureCore();
      if (disposed || !currentSettings?.enabled || !currentSettings?.areas?.captions) return;
      captionManager?.updateSettings(currentSettings);
    } catch (_error) {
    }
  }

  function disposeInstance(options = {}) {
    if (disposed) return;
    disposed = true;
    const restore = options.restore !== false;
    if (initRetryTimer) clearTimeout(initRetryTimer);
    initRetryTimer = null;
    if (routeChangeDebounceTimer) clearTimeout(routeChangeDebounceTimer);
    routeChangeDebounceTimer = null;
    if (routePoll) clearInterval(routePoll);
    routePoll = null;
    if (contextWatchTimer) clearInterval(contextWatchTimer);
    contextWatchTimer = null;
    if (settingsUnsubscribe) {
      try { settingsUnsubscribe(); } catch (_error) {}
      settingsUnsubscribe = null;
    }
    if (runtimeMessageListener && chrome?.runtime?.onMessage?.removeListener) {
      try { chrome.runtime.onMessage.removeListener(runtimeMessageListener); } catch (_error) {}
    }
    runtimeMessageListener = null;
    if (lifecycleController) {
      try { lifecycleController.abort(); } catch (_error) {}
      lifecycleController = null;
    }
    try { domTranslator?.stop({ restore }); } catch (_error) {}
    try { captionManager?.stop({ restore }); } catch (_error) {}
    domTranslator = null;
    captionManager = null;
    try { statusIndicator?.destroy?.(); } catch (_error) {}
    statusIndicator = null;
    if (translationManager) {
      try { void translationManager.flushPersist?.(); } catch (_error) {}
      try { translationManager.destroy(); } catch (_error) {}
      translationManager = null;
    }
    corePromise = null;
  }

  async function initialize() {
    if (initialized || disposed) return;
    initialized = true;
    if (!shouldActivateHere()) {
      return;
    }
    try { window.dispatchEvent(new CustomEvent("bte:takeover", { detail: instanceId })); } catch (_error) {}
    try {
      await ensureCore();
    } catch (error) {
      console.warn("BTE initialization failed, retrying:", error);
      initialized = false;
      corePromise = null;
      if (!disposed) {
        if (initRetryTimer) clearTimeout(initRetryTimer);
        initRetryTimer = setTimeout(() => {
          initRetryTimer = null;
          initialize();
        }, 1500);
      }
      return;
    }
    if (disposed) return;
    lifecycleController = new AbortController();
    const listenerOptions = { signal: lifecycleController.signal };

    if (window.top === window.self) {
      statusIndicator = new StatusIndicator();
      translationManager.setStatusListener((status) => statusIndicator?.update(status));
      statusIndicator.setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
      window.addEventListener("offline", () => statusIndicator?.setOffline(true), listenerOptions);
      window.addEventListener("online", () => {
        statusIndicator?.setOffline(false);
        catchUp();
      }, listenerOptions);
    }

    domTranslator = new ROOT.DomTranslator(translationManager, settingsManager);
    await domTranslator.initialize();
    if (disposed) return;

    settingsUnsubscribe = settingsManager.onChange((next) => {
      applySettings(next).catch((error) => console.warn("BTE applySettings failed:", error));
    });

    await applySettings(currentSettings);
    if (disposed) return;
    registerRuntimeHandlers();
    startRoutePolling();
    startContextWatch();
    window.addEventListener("pagehide", () => {
      ROOT.pageUnloading = true;
      try { translationManager?.flushPersist?.(); } catch (_error) {}
    }, listenerOptions);
    window.addEventListener("pageshow", (event) => {
      ROOT.pageUnloading = false;
      if (event.persisted) catchUp();
    }, listenerOptions);
    let hiddenAt = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        try { translationManager?.flushPersist?.(); } catch (_error) {}
      } else if (hiddenAt && Date.now() - hiddenAt > 30000) {
        catchUp();
      }
    }, listenerOptions);
    // A newer copy of the extension (after an update) takes over this page.
    window.addEventListener("bte:takeover", (event) => {
      if (event.detail === instanceId) return;
      disposeInstance({ restore: true });
    }, listenerOptions);
  }

  function startContextWatch() {
    if (contextWatchTimer) clearInterval(contextWatchTimer);
    contextWatchTimer = setInterval(() => {
      if (disposed) return;
      let alive = true;
      try {
        alive = !!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
      } catch (_error) {
        alive = false;
      }
      if (alive) return;
      if (contextWatchTimer) clearInterval(contextWatchTimer);
      contextWatchTimer = null;
      disposeInstance({ restore: false });
    }, 4000);
  }

  if (document.readyState === "loading") {
    void primeCaptions();
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
