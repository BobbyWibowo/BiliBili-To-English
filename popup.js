document.addEventListener("DOMContentLoaded", async () => {
  const SettingsManager = window.BTE?.SettingsManager;
  if (!SettingsManager) return;
  const standalone = await detectStandalonePage();
  if (standalone) {
    document.documentElement.classList.add("standalone");
    document.body.classList.add("standalone");
  }

  const settingsManager = new SettingsManager();
  await languageManager.initialize();
  let settings = await settingsManager.initialize();
  let applying = false;
  let hintTimer = null;
  let panelHintTimer = null;
  let updateDismissed = false;
  let lastReleaseTag = null;
  let updateStatusKey = "";

  const UPDATE_INFO_KEY = "bteUpdateInfoV2";
  const REPO_URL = "https://github.com/BobbyWibowo/BiliBili-To-English";
  const GITHUB_RELEASE_API = "https://api.github.com/repos/BobbyWibowo/BiliBili-To-English/releases/tags/firefox-build";
  const GITHUB_RELEASE_PAGE = `${REPO_URL}/releases/tag/firefox-build`;

  const els = {
    appVersion: document.getElementById("appVersion"),
    enableBtn: document.getElementById("enableBtn"),
    enableLabel: document.getElementById("enableLabel"),
    bilingualBtn: document.getElementById("bilingualBtn"),
    languageSelect: document.getElementById("languageSelect"),
    serviceList: document.getElementById("serviceList"),
    engineStatus: document.getElementById("engineStatus"),
    azureApiKey: document.getElementById("azureApiKey"),
    azureRegion: document.getElementById("azureRegion"),
    deeplKey: document.getElementById("deeplKey"),
    deeplEndpoint: document.getElementById("deeplEndpoint"),
    optimizeUsage: document.getElementById("optimizeUsage"),
    baiduAppid: document.getElementById("baiduAppid"),
    baiduSecret: document.getElementById("baiduSecret"),
    baiduPlan: document.getElementById("baiduPlan"),
    youdaoAppKey: document.getElementById("youdaoAppKey"),
    youdaoAppSecret: document.getElementById("youdaoAppSecret"),
    papagoClientId: document.getElementById("papagoClientId"),
    papagoClientSecret: document.getElementById("papagoClientSecret"),
    cacheCount: document.getElementById("cacheCount"),
    cacheSize: document.getElementById("cacheSize"),
    aboutVersion: document.getElementById("aboutVersion"),
    installSource: document.getElementById("installSource"),
    checkUpdatesBtn: document.getElementById("checkUpdatesBtn"),
    updateBanner: document.getElementById("updateBanner"),
    updateBannerTitle: document.getElementById("updateBannerTitle"),
    updateBannerSub: document.getElementById("updateBannerSub"),
    updateBannerGo: document.getElementById("updateBannerGo"),
    updateBannerClose: document.getElementById("updateBannerClose"),
    bilingualPage: document.getElementById("bilingualPage"),
    bilingualComments: document.getElementById("bilingualComments"),
    bilingualDynamic: document.getElementById("bilingualDynamic"),
    bilingualDanmaku: document.getElementById("bilingualDanmaku"),
    bilingualCaptions: document.getElementById("bilingualCaptions"),
    areaPage: document.getElementById("areaPage"),
    areaComments: document.getElementById("areaComments"),
    areaDynamic: document.getElementById("areaDynamic"),
    areaDanmaku: document.getElementById("areaDanmaku"),
    areaCaptions: document.getElementById("areaCaptions"),
    areaCreatorPages: document.getElementById("areaCreatorPages"),
    cacheEnabled: document.getElementById("cacheEnabled"),
    blurCaptionToggle: document.getElementById("blurCaptionToggle"),
    hoverTranslateToggle: document.getElementById("hoverTranslateToggle"),
    clearCacheBtn: document.getElementById("clearCacheBtn"),
    darkModeToggle: document.getElementById("darkModeToggle"),
    saveHint: document.getElementById("saveHint"),
    updateStatus: document.getElementById("updateStatus"),
    githubBtn: document.getElementById("githubBtn"),
    docsBtn: document.getElementById("docsBtn"),
    updateBtn: document.getElementById("updateBtn"),
    verWrap: document.getElementById("verWrap"),
    verNew: document.getElementById("verNew"),
    fitTextToggle: document.getElementById("fitTextToggle"),
    properNounsToggle: document.getElementById("properNounsToggle"),
    glossaryToggle: document.getElementById("glossaryToggle"),
    glossaryImportBtn: document.getElementById("glossaryImportBtn"),
    glossaryBrowseBtn: document.getElementById("glossaryBrowseBtn"),
    glossaryFileInput: document.getElementById("glossaryFileInput"),
    glossaryList: document.getElementById("glossaryList"),
    glossaryMessage: document.getElementById("glossaryMessage"),
    excludeSelectorsInput: document.getElementById("excludeSelectorsInput"),
  };
  if (!standalone && els.glossaryImportBtn) {
    els.glossaryImportBtn.dataset.i18n = "glossaryImportTab";
  }

  const localVersion = chrome?.runtime?.getManifest?.().version || "0.0.0";
  let latestVersionTag = "";
  let lastCacheBytes = 0;
  let lastCacheCount = 0;
  let lastCacheMaxEntries = 80000;
  let lastCacheMaxBytes = 10 * 1024 * 1024;
  els.appVersion.textContent = `v${localVersion}`;

  const BILINGUAL_AREAS = ["page", "comments", "dynamic", "danmaku", "captions"];
  const SERVICE_IDS = ["google", "microsoft", "yandex", "azure", "deepl", "baidu", "youdao", "papago"];
  const ENGINE_ICONS = {
    google:
      '<svg viewBox="0 0 48 48" width="16" height="16"><path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"/><path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.69 28.18C11.25 26.86 11 25.45 11 24s.25-2.86.69-4.18v-5.7H4.34C2.85 17.09 2 20.45 2 24s.85 6.91 2.34 9.88l7.35-5.7z"/><path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"/></svg>',
    microsoft:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="2" y="2" width="9" height="9" fill="#F25022"/><rect x="13" y="2" width="9" height="9" fill="#7FBA00"/><rect x="2" y="13" width="9" height="9" fill="#00A4EF"/><rect x="13" y="13" width="9" height="9" fill="#FFB900"/></svg>',
    azure:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#0078D4"/><path d="M7.2 17.2 11.4 6.8h1.9l4.2 10.4h-2.15l-.86-2.25h-4.3l-.86 2.25H7.2Zm3.55-3.95h2.55L12.05 9.7l-1.3 3.55Z" fill="#fff"/></svg>',
    deepl:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#0f2b46"/><text x="12" y="17" font-size="13" fill="#fff" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700">D</text></svg>',
    yandex:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#fc3f1d"/><text x="12" y="17.5" font-size="14" fill="#fff" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700">Я</text></svg>',
    baidu:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#4e6ef2"/><g fill="#fff"><ellipse cx="12" cy="15.2" rx="3.5" ry="2.7"/><circle cx="7.5" cy="11.4" r="1.5"/><circle cx="10.4" cy="8.9" r="1.5"/><circle cx="13.6" cy="8.9" r="1.5"/><circle cx="16.5" cy="11.4" r="1.5"/></g></svg>',
    youdao:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#00a870"/><path d="M12 7.2c-1.7-1-4-1.2-5.9-1.05a.9.9 0 0 0-.85.9v8.1c0 .53.44.94.97.9 1.7-.13 3.9.08 5.28.98M12 7.2c1.7-1 4-1.2 5.9-1.05a.9.9 0 0 1 .85.9v8.1c0 .53-.44.94-.97.9-1.7-.13-3.9.08-5.28.98M12 7.2V17.9" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    papago:
      '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#08cf5d"/><path d="M6 6.8h12a1.6 1.6 0 0 1 1.6 1.6v5.4a1.6 1.6 0 0 1-1.6 1.6h-5.2l-3.6 2.7v-2.7H6a1.6 1.6 0 0 1-1.6-1.6V8.4A1.6 1.6 0 0 1 6 6.8Z" fill="#fff"/><circle cx="9.3" cy="11.1" r="1.05" fill="#08cf5d"/><circle cx="12" cy="11.1" r="1.05" fill="#08cf5d"/><circle cx="14.7" cy="11.1" r="1.05" fill="#08cf5d"/></svg>',
  };
  function setIcon(el, markup) {
    if (!el) return;
    const value = String(markup || "");
    if (!value.trim().startsWith("<svg")) {
      el.textContent = value;
      return;
    }
    const source = /\sxmlns=/.test(value) ? value : value.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const svg = doc.documentElement;
    if (!svg || svg.nodeName.toLowerCase() !== "svg") {
      el.textContent = "";
      return;
    }
    el.replaceChildren(document.importNode(svg, true));
  }

  const ENGINE_I18N_KEY = {
    google: "svcGoogle", microsoft: "svcMicrosoft", azure: "svcAzure", yandex: "svcYandex",
    baidu: "svcBaidu", youdao: "svcYoudao", papago: "svcPapago", deepl: "svcDeepL",
  };
  const ENGINE_FALLBACK_NAME = {
    google: "Google Translate", microsoft: "Microsoft Translator (Web)",
    azure: "Azure AI Translator", yandex: "Yandex Translate", baidu: "Baidu Translate",
    youdao: "Youdao Translate", papago: "Naver Papago", deepl: "DeepL",
  };
  const engineName = (id) => (I18N && I18N[ENGINE_I18N_KEY[id]]) || ENGINE_FALLBACK_NAME[id] || id;

  const openDropdowns = [];
  const dropdownSelectRefs = {};
  document.addEventListener("click", () => openDropdowns.forEach((d) => d.close()));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const hadDropdown = !!document.querySelector(".icon-dd.open");
    openDropdowns.forEach((d) => d.close());
    if (hadDropdown) return;
    const modal = document.getElementById("errModal");
    if (modal && modal.classList.contains("open")) {
      modal.classList.remove("open");
      return;
    }
    const panel = document.querySelector(".view-panel.open");
    if (panel) {
      dismissPanels();
      event.preventDefault();
    }
  });

  function createIconDropdown(ids, items, onSelect) {
    const dd = document.getElementById(ids.dd);
    const btn = document.getElementById(ids.btn);
    const list = document.getElementById(ids.list);
    const nameEl = ids.name ? document.getElementById(ids.name) : null;
    const iconEl = ids.icon ? document.getElementById(ids.icon) : null;
    if (!dd || !btn || !list) return null;
    const onSelectRef = dropdownSelectRefs[ids.dd] || (dropdownSelectRefs[ids.dd] = { fn: onSelect });
    const close = () => {
      if (!dd.classList.contains("open")) return;
      dd.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    };
    if (!openDropdowns.some((d) => d.id === ids.dd)) openDropdowns.push({ id: ids.dd, close });
    list.innerHTML = "";
    items.forEach((item) => {
      const li = document.createElement("li");
      li.className = "icon-dd-item";
      li.setAttribute("role", "option");
      li.tabIndex = -1;
      li.dataset.value = item.value;
      const ic = document.createElement("span");
      ic.className = "icon-dd-ic";
      setIcon(ic, item.iconHtml);
      const lbl = document.createElement("span");
      lbl.className = "icon-dd-lbl";
      lbl.textContent = item.label;
      li.appendChild(ic);
      li.appendChild(lbl);
      list.appendChild(li);
    });
    if (!list.dataset.bteBound) {
      list.dataset.bteBound = "1";
      list.addEventListener("click", (event) => {
        const li = event.target.closest(".icon-dd-item");
        if (!li || !list.contains(li)) return;
        event.stopPropagation();
        close();
        onSelectRef.fn(li.dataset.value);
        btn.focus();
      });
      list.addEventListener("keydown", (event) => {
        const options = Array.from(list.querySelectorAll(".icon-dd-item"));
        const index = options.indexOf(document.activeElement);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          const next = options[(index + step + options.length) % options.length];
          if (next) next.focus();
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          const next = event.key === "Home" ? options[0] : options[options.length - 1];
          if (next) next.focus();
        } else if ((event.key === "Enter" || event.key === " ") && index >= 0) {
          event.preventDefault();
          close();
          onSelectRef.fn(options[index].dataset.value);
          btn.focus();
        } else if (event.key === "Escape" || event.key === "Tab") {
          close();
          if (event.key === "Escape") {
            event.stopPropagation();
            btn.focus();
          }
        }
      });
    }
    onSelectRef.fn = onSelect;
    if (!btn.dataset.bteBound) {
      btn.dataset.bteBound = "1";
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        const wasOpen = dd.classList.contains("open");
        openDropdowns.forEach((d) => d.close());
        if (!wasOpen) {
          dd.classList.add("open");
          btn.setAttribute("aria-expanded", "true");
          if (event.detail === 0) {
            const current = list.querySelector(".icon-dd-item.active") || list.querySelector(".icon-dd-item");
            if (current) current.focus();
          }
        }
      });
      btn.addEventListener("keydown", (event) => {
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !dd.classList.contains("open")) {
          event.preventDefault();
          btn.click();
          const current = list.querySelector(".icon-dd-item.active") || list.querySelector(".icon-dd-item");
          if (current) current.focus();
        }
      });
    }
    return {
      close,
      setValue(value) {
        const item = items.find((x) => x.value === value) || items[0];
        if (!item) return;
        if (iconEl) setIcon(iconEl, item.iconHtml);
        if (nameEl) nameEl.textContent = item.label;
        list.querySelectorAll(".icon-dd-item").forEach((li) => {
          const on = li.dataset.value === value;
          li.classList.toggle("active", on);
          li.setAttribute("aria-selected", String(on));
        });
      },
    };
  }

  let languageDropdown = null;

  function buildLanguageDropdown() {
    if (!els.languageSelect || !window.languageManager) return;
    const available = languageManager.getAvailableLanguages();
    const items = Object.entries(available).map(([code, info]) => ({
      value: code, label: (info && info.name) || code, iconHtml: (info && info.flag) || "",
    }));
    languageDropdown = createIconDropdown(
      { dd: "languageDropdown", btn: "languageDropdownBtn", list: "languageDropdownList", name: "languageDropdownName", icon: "languageFlag" },
      items,
      (value) => {
        if (els.languageSelect.value !== value) {
          els.languageSelect.value = value;
          els.languageSelect.dispatchEvent(new Event("change"));
        }
      }
    );
  }

  function setLanguageDropdown(code) {
    if (languageDropdown) languageDropdown.setValue(code);
  }

  function engineReasonText(reason) {
    if (reason === "captcha") return I18N.svcCaptcha || "is blocked by a captcha";
    if (reason === "cooldown") return I18N.svcCooldown || "is paused";
    if (reason === "rate-limited") return I18N.svcRateLimited || "hit its rate limit";
    if (reason === "timeout") return I18N.svcTimeout || "timed out";
    if (reason === "offline" || reason === "network") return I18N.svcNoConnect || "cannot connect";
    if (reason === "missing-key" || reason === "missing-credentials") return I18N.svcNotConfigured || "is not configured";
    if (reason === "quota-exceeded") return I18N.svcQuota || "exhausted its quota";
    return I18N.svcUnavailable || "is unavailable";
  }

  function engineNeedsSetup(engine) {
    const s = settings || {};
    const has = (v) => !!(v && String(v).trim());
    if (engine === "deepl") return !has(s.deepl && s.deepl.apiKey);
    if (engine === "azure") return !has(s.azure && s.azure.apiKey);
    if (engine === "baidu") return !(has(s.baidu && s.baidu.appid) && has(s.baidu && s.baidu.secret));
    if (engine === "youdao") return !(has(s.youdao && s.youdao.appKey) && has(s.youdao && s.youdao.appSecret));
    if (engine === "papago") return !(has(s.papago && s.papago.clientId) && has(s.papago && s.papago.clientSecret));
    return false;
  }

  let lastRuntimeStatus = null;

  function updateEngineStatusLine() {
    const el = els.engineStatus;
    if (!el) return;
    const enabled =
      Array.isArray(settings?.enabledServices) && settings.enabledServices.length
        ? settings.enabledServices
        : ["google"];
    const engine = enabled[0] || "google";
    if (engineNeedsSetup(engine)) {
      const name = engineName(engine);
      el.textContent = (I18N.svcNeedsKeyShort
        ? I18N.svcNeedsKeyShort.replace("{name}", name)
        : `${name} needs an API key.`);
      el.className = "engine-status setup";
      el.style.display = "block";
      return;
    }
    const status = lastRuntimeStatus;
    if (!status || !status.fellBack || !status.active) {
      el.style.display = "none";
      el.textContent = "";
      el.className = "engine-status";
      return;
    }
    const selName = engineName(status.selected);
    const actName = engineName(status.active);
    el.textContent = `${selName} ${engineReasonText(status.reason)}. ${I18N.svcUsing || "Using"} ${actName}.`;
    el.className = "engine-status warn";
    el.style.display = "block";
  }

  let shownErrorSignature = "";
  function showErrorModal(title, message, code) {
    const back = document.getElementById("errModal");
    if (!back) return;
    const msgEl = document.getElementById("errModalMsg");
    const codeEl = document.getElementById("errModalCode");
    if (msgEl) msgEl.textContent = message || "";
    if (codeEl) {
      codeEl.textContent = code || "";
      codeEl.style.display = code ? "block" : "none";
    }
    const titleEl = document.getElementById("errModalTitle");
    if (titleEl && title) titleEl.textContent = title;
    back.classList.add("open");
  }
  function closeErrorModal() {
    document.getElementById("errModal")?.classList.remove("open");
  }
  function maybeReportError(status) {
    if (!status || status.ok !== false) return;
    // Only report a failure that is still current; a single failed batch minutes ago says
    // nothing about the engine now and used to pop this dialog on every popup open.
    if (!status.at || Date.now() - status.at > 2 * 60 * 1000) return;
    const signature = `${status.selected}:${status.reason}`;
    if (signature === shownErrorSignature) return;
    shownErrorSignature = signature;
    const name = engineName(status.selected) || "Translation";
    showErrorModal(
      I18N.errTitle || "Translation problem",
      `${name} ${engineReasonText(status.reason)}.`,
      [
        `engine: ${status.selected}`,
        `reason: ${status.reason || "unknown"}`,
        `time: ${new Date(status.at || Date.now()).toISOString()}`,
        `version: ${localVersion}`,
        `browser: ${browserFamily()} (${navigator.userAgent.match(/(Firefox|Edg|OPR|Chrome)\/[\d.]+/)?.[0] || "unknown"})`,
        `target: ${(settings && settings.targetLanguage) || "en"}`,
      ].join("\n")
    );
  }

  const SUPPORTED_TAB_PATTERNS = [
    "https://*.bilibili.com/*",
    "https://bilibili.com/*",
    "https://*.biligame.com/*",
    "https://biligame.com/*",
  ];

  function isSupportedHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return (
      host === "bilibili.com" ||
      host.endsWith(".bilibili.com") ||
      host === "biligame.com" ||
      host.endsWith(".biligame.com")
    );
  }

  function refreshPageHint() {
    const hint = document.getElementById("pageHint");
    if (!hint || !chrome?.tabs?.query) return;
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      void chrome.runtime?.lastError;
      const url = String((tabs && tabs[0] && tabs[0].url) || "");
      let supported = false;
      try {
        supported = isSupportedHost(new URL(url).hostname);
      } catch (_error) {
      }
      hint.style.display = url && !supported ? "block" : "none";
    });
  }

  function refreshShortcutHint() {
    if (!chrome?.commands?.getAll) return;
    try {
      chrome.commands.getAll((commands) => {
        void chrome.runtime?.lastError;
        const cmd = (commands || []).find((c) => c.name === "toggle-translation");
        if (!cmd || !cmd.shortcut) return;
        els.enableBtn.title = (I18N.shortcutHint || "Shortcut: {k}").replace("{k}", cmd.shortcut);
      });
    } catch (_error) {
    }
  }

  function refreshEngineStatus() {
    if (!els.engineStatus || !chrome?.tabs?.query) { updateEngineStatusLine(); return; }
    chrome.tabs.query({ url: SUPPORTED_TAB_PATTERNS }, (tabs) => {
      // Prefer the tab the user is looking at when several supported tabs are open.
      const list = tabs || [];
      const tab = list.find((t) => t.active && t.highlighted) || list.find((t) => t.active) || list[0];
      if (!tab) { lastRuntimeStatus = null; updateEngineStatusLine(); return; }
      try {
        chrome.tabs.sendMessage(tab.id, { type: "bte:getEngineStatus" }, (resp) => {
          void chrome.runtime?.lastError;
          lastRuntimeStatus = resp && resp.status;
          updateEngineStatusLine();
          maybeReportError(lastRuntimeStatus);
        });
      } catch (_error) {
        lastRuntimeStatus = null;
        updateEngineStatusLine();
      }
    });
  }

  function browserFamily() {
    let scheme = "";
    try {
      scheme = String(chrome?.runtime?.getURL?.("") || location.protocol || "");
    } catch (_error) {
    }
    if (scheme.startsWith("moz-extension")) return "firefox";
    if (scheme.startsWith("chrome-extension")) {
      return /\bEdg[A-Z]?\//.test(navigator.userAgent) ? "edge" : "chrome";
    }
    if (scheme.startsWith("safari-web-extension")) return "safari";
    return /Firefox/i.test(navigator.userAgent) ? "firefox" : "chrome";
  }

  function compareVersions(a, b) {
    const parse = (v) =>
      String(v || "")
        .replace(/^v/i, "")
        .split(".")
        .map((part) => parseInt(part, 10) || 0);
    const aa = parse(a);
    const bb = parse(b);
    const len = Math.max(aa.length, bb.length);
    for (let i = 0; i < len; i += 1) {
      const av = aa[i] || 0;
      const bv = bb[i] || 0;
      if (av > bv) return 1;
      if (av < bv) return -1;
    }
    return 0;
  }

  function positionTooltip(info) {
    if (!info) return;
    const tip = info.querySelector(".tip");
    const stage = document.querySelector(".stage");
    if (!tip || !stage) return;
    const stageRect = stage.getBoundingClientRect();
    const panel = info.closest(".view-panel");
    const header = panel ? panel.querySelector(".panel-head") : null;
    const headerBottom = header ? header.getBoundingClientRect().bottom : stageRect.top;
    const topBoundary = Math.max(stageRect.top, headerBottom);
    const rect = info.getBoundingClientRect();
    const tipWidth = tip.offsetWidth;
    const tipHeight = tip.offsetHeight;
    if (!tipWidth || !tipHeight) return;
    const margin = 8;
    const aboveTop = rect.top - margin - tipHeight;
    tip.classList.toggle("below", aboveTop < topBoundary + 4);
    const centeredLeft = rect.left + rect.width / 2 - tipWidth / 2;
    const minLeft = stageRect.left + margin;
    const maxLeft = Math.max(minLeft, stageRect.right - margin - tipWidth);
    const clampedLeft = Math.min(Math.max(centeredLeft, minLeft), maxLeft);
    tip.style.setProperty("--tip-shift", `${clampedLeft - centeredLeft}px`);
  }

  document.addEventListener("mouseover", (event) => {
    const info = event.target && event.target.closest ? event.target.closest(".info") : null;
    if (info) positionTooltip(info);
  });
  document.addEventListener("focusin", (event) => {
    const info = event.target && event.target.closest ? event.target.closest(".info") : null;
    if (info) positionTooltip(info);
  });
  document.addEventListener(
    "scroll",
    () => {
      const info = document.querySelector(".info:hover");
      if (info) positionTooltip(info);
    },
    true
  );

  function showHint(text, timeoutMs = 1500) {
    els.saveHint.textContent = text;
    els.saveHint.classList.add("show");
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      els.saveHint.classList.remove("show");
      els.saveHint.textContent = "";
    }, timeoutMs);
    const openPanel = document.querySelector(".view-panel.open");
    const panelHint = openPanel ? openPanel.querySelector("[data-panel-hint]") : null;
    if (panelHint) {
      panelHint.textContent = text;
      panelHint.classList.add("show");
      if (panelHintTimer) clearTimeout(panelHintTimer);
      panelHintTimer = setTimeout(() => {
        panelHint.classList.remove("show");
        panelHint.textContent = "";
      }, timeoutMs);
    }
  }

  let installTypeCache = null;
  function installSourceLabel() {
    const family = browserFamily();
    const storeName =
      family === "firefox"
        ? I18N.srcAmo || "Firefox Add-ons"
        : family === "edge"
        ? I18N.srcEdge || "Edge Add-ons"
        : I18N.srcWebStore || "Chrome Web Store";
    const source = I18N.srcSource || "Source";
    if (installTypeCache === "normal") return storeName;
    if (installTypeCache === "development") return source;
    if (installTypeCache === "sideload") return I18N.srcSideload || "Sideloaded";
    if (installTypeCache === "admin") return I18N.srcAdmin || "Installed by admin";
    try {
      const mf = chrome?.runtime?.getManifest?.() || {};
      const hasUpdateUrl = !!(mf.update_url || mf.browser_specific_settings?.gecko?.update_url);
      if (hasUpdateUrl) return storeName;
    } catch (_error) {
    }
    return source;
  }

  function detectInstallSource() {
    if (installTypeCache !== null) return installSourceLabel();
    installTypeCache = "";
    const applyInfo = (info) => {
      installTypeCache = (info && info.installType) || "";
      if (els.installSource) els.installSource.textContent = installSourceLabel();
    };
    const api =
      (typeof browser !== "undefined" && browser?.management) ||
      (typeof chrome !== "undefined" && chrome?.management) ||
      null;
    if (api && typeof api.getSelf === "function") {
      try {
        const maybePromise = api.getSelf((info) => {
          void (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.lastError);
          if (info) applyInfo(info);
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(applyInfo).catch(() => {});
        }
      } catch (_error) {
      }
    }
    return installSourceLabel();
  }

  function formatBytes(n) {
    const B = I18N.unitB || "B";
    const KB = I18N.unitKB || "KB";
    const MB = I18N.unitMB || "MB";
    if (!Number.isFinite(n) || n <= 0) return `0 ${KB}`;
    if (n < 1024) return `${n} ${B}`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} ${KB}`;
    return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} ${MB}`;
  }

  function renderCacheUsage() {
    if (els.cacheCount) {
      els.cacheCount.textContent = `${lastCacheCount.toLocaleString()} / ${lastCacheMaxEntries.toLocaleString()}`;
    }
    if (els.cacheSize) {
      els.cacheSize.textContent = `${formatBytes(lastCacheBytes)} / ${formatBytes(lastCacheMaxBytes)}`;
    }
  }

  function versionLabel(v) {
    return `${I18N.verPrefix || "v"}${String(v || "").replace(/^v/i, "")}`;
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          resolve(null);
          return;
        }
        chrome.runtime.sendMessage(payload, (response) => {
          void chrome.runtime?.lastError;
          resolve(response || null);
        });
      } catch (_error) {
        resolve(null);
      }
    });
  }

  function sendToBiliTabs(payload) {
    if (!chrome?.tabs?.query) return;
    chrome.tabs.query({ url: SUPPORTED_TAB_PATTERNS }, (tabs) => {
      (tabs || []).forEach((tab) => {
        chrome.tabs.sendMessage(tab.id, payload, () => {
          void chrome.runtime?.lastError;
        });
      });
    });
  }

  function buildLanguageSelect() {
    const options = languageManager.getAvailableLanguages();
    els.languageSelect.innerHTML = "";
    Object.entries(options).forEach(([code, info]) => {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = `${info.flag ? `${info.flag} ` : ""}${info.name}`;
      els.languageSelect.appendChild(option);
    });
  }

  let I18N = (window.popupI18n && window.popupI18n.en) || {};

  function setI18nText(el, text) {
    const suffix = el.children.length ? " " : "";
    let done = false;
    el.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE && node.nodeValue.trim()) {
        if (!done) { node.nodeValue = text + suffix; done = true; }
        else { node.nodeValue = ""; }
      }
    });
    if (!done) el.insertBefore(document.createTextNode(text + suffix), el.firstChild);
  }

  function applyI18n(lang) {
    const all = window.popupI18n || {};
    I18N = { ...(all.en || {}), ...(all[lang] || {}) };
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const v = I18N[el.getAttribute("data-i18n")];
      if (v) setI18nText(el, v);
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      const v = I18N[el.getAttribute("data-i18n-ph")];
      if (v) el.setAttribute("placeholder", v);
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const v = I18N[el.getAttribute("data-i18n-title")];
      if (v) el.setAttribute("title", v);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
      const v = I18N[el.getAttribute("data-i18n-aria")];
      if (v) el.setAttribute("aria-label", v);
    });
    buildBilingualSelects();
    els.appVersion.textContent = versionLabel(localVersion);
    if (els.verNew && latestVersionTag) els.verNew.textContent = versionLabel(latestVersionTag);
    if (els.cacheSize) renderCacheUsage();
    if (els.installSource) els.installSource.textContent = installSourceLabel();
    if (lastReleaseTag) applyUpdateUI(lastReleaseTag);
    else if (updateStatusKey) setUpdateStatus(updateStatusKey);
    if (document.documentElement) document.documentElement.lang = lang || "en";
    if (els.enableBtn && els.enableBtn.title) refreshShortcutHint();
  }

  const MODE_ICONS = {
    off: '<svg width="22" height="15" viewBox="0 0 22 15" fill="none"><rect x="1" y="5" width="20" height="4.5" rx="1.6" fill="currentColor" opacity="0.95"/></svg>',
    stacked: '<svg width="22" height="15" viewBox="0 0 22 15" fill="none"><rect x="1" y="1.5" width="20" height="4" rx="1.4" fill="currentColor" opacity="0.32"/><rect x="1" y="9" width="20" height="4" rx="1.4" fill="currentColor" opacity="0.95"/></svg>',
    sideBySide: '<svg width="22" height="15" viewBox="0 0 22 15" fill="none"><rect x="1" y="5" width="9" height="4.5" rx="1.5" fill="currentColor" opacity="0.32"/><rect x="12" y="5" width="9" height="4.5" rx="1.5" fill="currentColor" opacity="0.95"/></svg>',
  };

  const BILINGUAL_IDS = [
    "bilingualPage", "bilingualComments", "bilingualDynamic", "bilingualDanmaku", "bilingualCaptions",
  ];
  const bilingualDropdowns = {};

  function modeOptions() {
    return [
      { value: "off", label: I18N.modeOff || "Translation only", iconHtml: MODE_ICONS.off },
      { value: "stacked", label: I18N.modeStacked || "Both, stacked", iconHtml: MODE_ICONS.stacked },
      { value: "sideBySide", label: I18N.modeSide || "Both, side by side", iconHtml: MODE_ICONS.sideBySide },
    ];
  }

  function buildBilingualSelects() {
    const options = modeOptions();
    BILINGUAL_IDS.forEach((id) => {
      const select = els[id];
      if (!select) return;
      const current = select.value;
      select.innerHTML = "";
      options.forEach((mode) => {
        const option = document.createElement("option");
        option.value = mode.value;
        option.textContent = mode.label;
        select.appendChild(option);
      });
      if (current) select.value = current;
      bilingualDropdowns[id] = createIconDropdown(
        { dd: `${id}Dd`, btn: `${id}DdBtn`, list: `${id}DdList`, name: `${id}DdName`, icon: `${id}DdIcon` },
        options,
        (value) => {
          if (select.value !== value) {
            select.value = value;
            select.dispatchEvent(new Event("change"));
          }
        }
      );
      if (bilingualDropdowns[id]) bilingualDropdowns[id].setValue(select.value || "off");
    });
  }

  function setBilingualDropdown(id, value) {
    if (bilingualDropdowns[id]) bilingualDropdowns[id].setValue(value || "off");
  }

  function render(nextSettings) {
    applying = true;
    try {
      renderInner(nextSettings);
    } catch (error) {
      console.warn("BTE popup render failed:", error);
    } finally {
      applying = false;
    }
  }

  async function persistServiceList(hint) {
    if (!els.serviceList || applying) return;
    const items = Array.from(els.serviceList.querySelectorAll(".service-item"));
    const order = items.map((item) => item.dataset.service).filter(Boolean);
    const enabled = items
      .filter((item) => item.querySelector(".service-checkbox")?.checked)
      .map((item) => item.dataset.service)
      .filter(Boolean);
    if (!enabled.length) {
      render(settings);
      showHint(I18N.serviceRequired || "Keep at least one service enabled.");
      return;
    }
    const currentOrder = Array.isArray(settings?.serviceOrder) ? settings.serviceOrder : [];
    const currentEnabled = Array.isArray(settings?.enabledServices) ? settings.enabledServices : [];
    if (order.join("\u0000") === currentOrder.join("\u0000") &&
      enabled.join("\u0000") === currentEnabled.join("\u0000")) {
      return;
    }
    await persist({ serviceOrder: order, enabledServices: enabled }, hint || I18N.hintSaved || "Saved");
  }

  let draggedService = null;

  function renderServiceList() {
    if (!els.serviceList) return;
    const order = Array.isArray(settings?.serviceOrder) && settings.serviceOrder.length
      ? settings.serviceOrder
      : SERVICE_IDS.slice();
    const enabled = new Set(Array.isArray(settings?.enabledServices) ? settings.enabledServices : []);
    els.serviceList.innerHTML = "";
    order.forEach((serviceId) => {
      if (!ENGINE_ICONS[serviceId]) return;
      const name = engineName(serviceId);
      const item = document.createElement("li");
      item.className = "service-item";
      item.dataset.service = serviceId;
      item.draggable = true;
      item.classList.toggle("enabled", enabled.has(serviceId));

      const handle = document.createElement("span");
      handle.className = "service-handle";
      handle.tabIndex = 0;
      handle.setAttribute("role", "button");
      handle.setAttribute("aria-label", (I18N.serviceReorder || "Drag to reorder {name}").replace("{name}", name));
      handle.title = (I18N.serviceReorder || "Drag to reorder {name}").replace("{name}", name);
      handle.innerHTML = '<svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="9" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="9" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="9" cy="13" r="1.3"/></svg>';
      handle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        const sibling =
          event.key === "ArrowUp"
            ? item.previousElementSibling
            : item.nextElementSibling;
        if (!sibling) return;
        event.preventDefault();
        if (event.key === "ArrowUp") sibling.before(item);
        else sibling.after(item);
        persistServiceList();
        handle.focus();
      });

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "checkbox service-checkbox";
      checkbox.id = `serviceCheck-${serviceId}`;
      checkbox.checked = enabled.has(serviceId);
      checkbox.setAttribute("aria-label", name);
      checkbox.addEventListener("change", () => {
        const anyEnabled = Array.from(els.serviceList.querySelectorAll(".service-checkbox"))
          .some((box) => box.checked);
        if (!anyEnabled) {
          render(settings);
          showHint(I18N.serviceRequired || "Keep at least one service enabled.");
          return;
        }
        persistServiceList();
      });

      const icon = document.createElement("span");
      icon.className = "engine-icon";
      setIcon(icon, ENGINE_ICONS[serviceId]);

      const label = document.createElement("span");
      label.className = "service-name";
      label.textContent = name;

      item.append(handle, checkbox, icon, label);
      if (engineNeedsSetup(serviceId)) {
        const badge = document.createElement("span");
        badge.className = "needs-badge";
        badge.textContent = I18N.needsKey || "Needs key";
        item.append(badge);
      }

      item.addEventListener("dragstart", (event) => {
        if (event.target?.closest?.(".service-checkbox")) {
          event.preventDefault();
          return;
        }
        draggedService = { item };
        item.classList.add("dragging");
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          try { event.dataTransfer.setData("text/plain", serviceId); } catch (_error) {}
        }
      });
      item.addEventListener("dragover", (event) => {
        if (!draggedService || draggedService.item === item) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = item.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        if (after) item.after(draggedService.item);
        else item.before(draggedService.item);
      });
      item.addEventListener("drop", (event) => {
        if (draggedService) event.preventDefault();
      });
      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        draggedService = null;
        persistServiceList();
      });
      els.serviceList.appendChild(item);
    });
  }

  function renderInner(nextSettings) {
    settings = nextSettings;
    applyI18n(settings.targetLanguage || "en");
    const enabled = !!settings.enabled;
    els.enableBtn.classList.toggle("on", enabled);
    els.enableBtn.setAttribute("aria-pressed", String(enabled));
    els.enableLabel.textContent = enabled ? (I18N.on || "Translation on") : (I18N.enable || "Enable translation");

    els.languageSelect.value = settings.targetLanguage || "en";
    setLanguageDropdown(settings.targetLanguage || "en");
    renderServiceList();
    els.azureApiKey.value = settings.azure?.apiKey || "";
    els.azureRegion.value = settings.azure?.region || "";
    els.deeplKey.value = settings.deepl?.apiKey || "";
    els.deeplEndpoint.value = settings.deepl?.endpointMode || "auto";
    els.optimizeUsage.checked = settings.optimizeUsage === true;
    els.baiduAppid.value = settings.baidu?.appid || "";
    els.baiduSecret.value = settings.baidu?.secret || "";
    els.baiduPlan.value = settings.baidu?.plan || "standard";
    els.youdaoAppKey.value = settings.youdao?.appKey || "";
    els.youdaoAppSecret.value = settings.youdao?.appSecret || "";
    els.papagoClientId.value = settings.papago?.clientId || "";
    els.papagoClientSecret.value = settings.papago?.clientSecret || "";
    els.bilingualPage.value = settings.bilingual?.page || "off";
    els.bilingualComments.value = settings.bilingual?.comments || "off";
    els.bilingualDynamic.value = settings.bilingual?.dynamic || "off";
    els.bilingualDanmaku.value = settings.bilingual?.danmaku || "off";
    els.bilingualCaptions.value = settings.bilingual?.captions || "off";
    setBilingualDropdown("bilingualPage", els.bilingualPage.value);
    setBilingualDropdown("bilingualComments", els.bilingualComments.value);
    setBilingualDropdown("bilingualDynamic", els.bilingualDynamic.value);
    setBilingualDropdown("bilingualDanmaku", els.bilingualDanmaku.value);
    setBilingualDropdown("bilingualCaptions", els.bilingualCaptions.value);
    const anyBilingual = BILINGUAL_AREAS.some(
      (area) => (settings.bilingual?.[area] || "off") !== "off"
    );
    els.bilingualBtn.classList.toggle("on", anyBilingual);
    els.bilingualBtn.setAttribute("aria-pressed", String(anyBilingual));

    els.areaPage.checked = settings.areas?.page !== false;
    els.areaComments.checked = settings.areas?.comments !== false;
    els.areaDynamic.checked = settings.areas?.dynamic !== false;
    els.areaDanmaku.checked = !!settings.areas?.danmaku;
    els.areaCaptions.checked = settings.areas?.captions !== false;
    els.areaCreatorPages.checked = settings.areas?.creatorPages !== false;
    els.cacheEnabled.checked = settings.cache?.enabled !== false;
    if (els.blurCaptionToggle) els.blurCaptionToggle.checked = settings.learn?.blurCaption === true;
    if (els.hoverTranslateToggle) els.hoverTranslateToggle.checked = settings.learn?.hoverTranslate === true;
    if (els.fitTextToggle) els.fitTextToggle.checked = settings.learn?.fitText === true;
    if (els.properNounsToggle) els.properNounsToggle.checked = settings.learn?.properNouns === true;
    renderGlossaryList();
    if (els.excludeSelectorsInput) {
      const selectors = Array.isArray(settings.excludeSelectors) ? settings.excludeSelectors : [];
      els.excludeSelectorsInput.value = selectors.join("\n");
    }
    els.darkModeToggle.checked = settings.darkMode !== false;
    document.body.classList.toggle("light", settings.darkMode === false);
    updateEngineStatusLine();
    if (els.installSource) els.installSource.textContent = detectInstallSource();
    if (els.aboutVersion) els.aboutVersion.textContent = localVersion;
    refreshUpdateCopy();
  }

  function refreshUpdateCopy() {
    if (lastReleaseTag) applyUpdateUI(lastReleaseTag);
  }

  async function persist(partial, hint) {
    if (applying) return;
    const next = await settingsManager.update(partial);
    render(next);
    sendToBiliTabs({
      type: "bte:updateSettings",
      payload: partial,
    });
    if (settingsManager.lastPersistError) {
      showHint(I18N.hintSaveFailed || "Couldn't save settings", 3000);
      return;
    }
    showHint(hint || I18N.hintSaved || "Saved");
  }

  const GLOSSARY_STORAGE_KEY = window.BTE?.Glossary?.STORAGE_KEY || "bteGlossariesV1";
  let glossaryRenderSeq = 0;

  function readGlossaryStore() {
    return new Promise((resolve) => {
      const storage = chrome?.storage?.local;
      if (!storage || typeof storage.get !== "function") {
        resolve({});
        return;
      }
      try {
        storage.get([GLOSSARY_STORAGE_KEY], (data) => {
          void chrome.runtime?.lastError;
          const value = data && data[GLOSSARY_STORAGE_KEY];
          resolve(value && typeof value === "object" && !Array.isArray(value) ? value : {});
        });
      } catch (_error) {
        resolve({});
      }
    });
  }

  function writeGlossaryStore(value) {
    return new Promise((resolve) => {
      const storage = chrome?.storage?.local;
      if (!storage || typeof storage.set !== "function") {
        resolve({ ok: false, error: "storage unavailable" });
        return;
      }
      try {
        storage.set({ [GLOSSARY_STORAGE_KEY]: value }, () => {
          const error = chrome.runtime?.lastError;
          if (error) resolve({ ok: false, error: String(error.message || error) });
          else resolve({ ok: true });
        });
      } catch (error) {
        resolve({ ok: false, error: String(error?.message || error) });
      }
    });
  }

  function fillGlossaryMessage(template, value) {
    return String(template || "").replace("{name}", value || "").replace("{error}", value || "");
  }

  function setGlossaryMessage(text) {
    if (els.glossaryMessage) els.glossaryMessage.textContent = text || "";
  }

  async function persistGlossaryOrder(hint) {
    if (!els.glossaryList || applying) return;
    const ids = Array.from(els.glossaryList.querySelectorAll(".glossary-item"))
      .map((item) => item.dataset.glossaryId)
      .filter(Boolean);
    const current = Array.isArray(settings?.glossaries) ? settings.glossaries : [];
    const byId = new Map(current.map((item) => [item.id, item]));
    const next = ids.map((id) => byId.get(id)).filter(Boolean);
    if (next.length !== current.length) return;
    if (next.every((item, index) => item.id === current[index]?.id)) return;
    await persist({ glossaries: next }, hint);
  }

  let draggedGlossary = null;

  function renderGlossaryList() {
    if (!els.glossaryList) return;
    const renderSeq = ++glossaryRenderSeq;
    const list = Array.isArray(settings?.glossaries) ? settings.glossaries : [];
    if (els.glossaryToggle) {
      els.glossaryToggle.checked = settings?.learn?.glossary === true;
      els.glossaryToggle.disabled = list.length === 0;
    }
    els.glossaryList.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("li");
      empty.className = "hint glossary-empty";
      empty.textContent = I18N.glossaryEmpty || "No glossaries imported.";
      els.glossaryList.appendChild(empty);
      return;
    }
    const statsElements = new Map();
    list.forEach((glossary, index) => {
      const name = glossary.name || glossary.id;
      const item = document.createElement("li");
      item.className = "glossary-item";
      item.dataset.glossaryId = glossary.id;
      item.draggable = true;
      item.classList.toggle("enabled", glossary.enabled !== false);

      const handle = document.createElement("span");
      handle.className = "glossary-handle";
      handle.tabIndex = 0;
      handle.setAttribute("role", "button");
      handle.setAttribute("aria-label", (I18N.serviceReorder || "Drag to reorder {name}").replace("{name}", name));
      handle.title = (I18N.serviceReorder || "Drag to reorder {name}").replace("{name}", name);
      handle.innerHTML = '<svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="9" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="9" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="9" cy="13" r="1.3"/></svg>';
      handle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        const sibling = event.key === "ArrowUp" ? item.previousElementSibling : item.nextElementSibling;
        if (!sibling) return;
        event.preventDefault();
        if (event.key === "ArrowUp") sibling.before(item);
        else sibling.after(item);
        persistGlossaryOrder();
        handle.focus();
      });

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "checkbox glossary-checkbox";
      checkbox.checked = glossary.enabled !== false;
      checkbox.setAttribute("aria-label", name);
      checkbox.addEventListener("change", () => {
        const next = list.map((entry, entryIndex) =>
          entryIndex === index ? { ...entry, enabled: checkbox.checked } : entry
        );
        persist({ glossaries: next });
      });

      const info = document.createElement("span");
      info.className = "glossary-info";
      const label = document.createElement("span");
      label.className = "glossary-name";
      label.textContent = name;
      label.title = name;
      const stats = document.createElement("span");
      stats.className = "glossary-stats";
      info.append(label, stats);
      statsElements.set(glossary.id, stats);

      const target = document.createElement("span");
      target.className = "glossary-target";
      target.textContent = glossary.targetLanguage || "en";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "glossary-remove";
      remove.textContent = "×";
      remove.title = (I18N.glossaryRemove || "Remove {name}").replace("{name}", name);
      remove.setAttribute("aria-label", remove.title);
      remove.addEventListener("click", () => removeGlossary(glossary.id));

      item.addEventListener("dragstart", (event) => {
        if (event.target?.closest?.("input, button")) {
          event.preventDefault();
          return;
        }
        draggedGlossary = { item };
        item.classList.add("dragging");
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          try {
            event.dataTransfer.setData("text/plain", glossary.id);
          } catch (_error) {}
        }
      });
      item.addEventListener("dragover", (event) => {
        if (!draggedGlossary || draggedGlossary.item === item) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = item.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        if (after) item.after(draggedGlossary.item);
        else item.before(draggedGlossary.item);
      });
      item.addEventListener("drop", (event) => {
        if (draggedGlossary) event.preventDefault();
      });
      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        draggedGlossary = null;
        persistGlossaryOrder();
      });

      item.append(handle, checkbox, info, target, remove);
      els.glossaryList.appendChild(item);
    });
    readGlossaryStore().then((store) => {
      if (renderSeq !== glossaryRenderSeq) return;
      statsElements.forEach((statsEl, id) => {
        const entries = store[id]?.entries;
        if (!Array.isArray(entries)) return;
        statsEl.textContent = (I18N.glossaryEntries || "Entries: {count}").replace(
          "{count}",
          entries.length.toLocaleString()
        );
      });
    });
  }

  async function removeGlossary(id) {
    const store = await readGlossaryStore();
    const nextStore = { ...store };
    delete nextStore[id];
    const write = await writeGlossaryStore(nextStore);
    if (!write.ok) {
      setGlossaryMessage(fillGlossaryMessage(I18N.glossaryImportError || "Glossary error: {error}", write.error || "storage failed"));
      return;
    }
    const nextList = (Array.isArray(settings?.glossaries) ? settings.glossaries : []).filter((item) => item.id !== id);
    const partial = { glossaries: nextList };
    if (!nextList.length && settings?.learn?.glossary === true) {
      partial.learn = { glossary: false };
    }
    const next = await settingsManager.update(partial);
    render(next);
    sendToBiliTabs({ type: "bte:updateSettings", payload: partial });
    setGlossaryMessage(I18N.glossaryRemoved || "Glossary removed");
    showHint(I18N.glossaryRemoved || "Glossary removed");
  }

  async function importGlossaryFiles(files) {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    if (!window.BTE?.Glossary) {
      setGlossaryMessage(fillGlossaryMessage(I18N.glossaryImportError || "Glossary error: {error}", "glossary unavailable"));
      return;
    }
    const store = await readGlossaryStore();
    const nextStore = { ...store };
    const metadata = (Array.isArray(settings?.glossaries) ? settings.glossaries : []).map((item) => ({ ...item }));
    const imported = [];
    const errors = [];
    let totalEntries = Object.values(nextStore).reduce(
      (sum, bundle) => sum + (Array.isArray(bundle?.entries) ? bundle.entries.length : 0),
      0
    );
    for (const file of selected) {
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error("file is too large");
        let raw;
        try {
          raw = JSON.parse(await file.text());
        } catch (_error) {
          throw new Error("invalid JSON");
        }
        const bundle = window.BTE.Glossary.validateBundle(raw);
        const existingIndex = metadata.findIndex((item) => item.id === bundle.id);
        const previousEntries = Array.isArray(nextStore[bundle.id]?.entries) ? nextStore[bundle.id].entries.length : 0;
        const baseEntries = totalEntries - previousEntries;
        if (baseEntries + bundle.entries.length > window.BTE.Glossary.MAX_TOTAL_ENTRIES) {
          throw new Error("too many total entries");
        }
        const baseCount = metadata.filter((item) => item.id !== bundle.id).length;
        if (baseCount >= window.BTE.Glossary.MAX_GLOSSARIES) {
          throw new Error("too many glossaries");
        }
        nextStore[bundle.id] = bundle;
        totalEntries = baseEntries + bundle.entries.length;
        const entry = {
          id: bundle.id,
          name: bundle.name,
          targetLanguage: bundle.targetLanguage,
          enabled: existingIndex >= 0 ? metadata[existingIndex].enabled !== false : true,
        };
        if (existingIndex >= 0) metadata[existingIndex] = entry;
        else metadata.push(entry);
        imported.push(bundle.name);
      } catch (error) {
        errors.push(`${file.name}: ${error?.message || error}`);
      }
    }
    if (imported.length) {
      const write = await writeGlossaryStore(nextStore);
      if (!write.ok) {
        errors.push(write.error || "storage failed");
      } else {
        const next = await settingsManager.update({ glossaries: metadata });
        render(next);
        sendToBiliTabs({ type: "bte:updateSettings", payload: { glossaries: metadata } });
      }
    }
    const parts = [];
    if (imported.length) {
      parts.push((I18N.glossaryImported || "Imported {name}").replace("{name}", imported.join(", ")));
    }
    if (errors.length) {
      parts.push(fillGlossaryMessage(I18N.glossaryImportError || "Glossary error: {error}", errors.join("; ")));
    }
    setGlossaryMessage(parts.join(" "));
    if (imported.length) showHint(I18N.hintSaved || "Saved");
  }

  async function getCachedUpdateInfo() {
    if (!chrome?.storage?.local) return null;
    const data = await new Promise((resolve) => chrome.storage.local.get([UPDATE_INFO_KEY], resolve));
    return data?.[UPDATE_INFO_KEY] || null;
  }

  async function setCachedUpdateInfo(info) {
    if (!chrome?.storage?.local) return;
    await new Promise((resolve) => chrome.storage.local.set({ [UPDATE_INFO_KEY]: info }, resolve));
  }

  function setUpdateStatus(key) {
    updateStatusKey = key;
    if (!els.updateStatus) return;
    els.updateStatus.classList.remove("upd");
    els.updateStatus.textContent = I18N[key] || "";
  }

  function applyUpdateUI(releaseTag) {
    if (!releaseTag) return;
    lastReleaseTag = releaseTag;
    const isNew = compareVersions(releaseTag, localVersion) > 0;
    if (isNew) {
      const avail = (I18N.updAvailable || "Version {v} is available").replace("{v}", versionLabel(releaseTag));
      els.updateStatus.textContent = avail;
      els.updateStatus.classList.add("upd");
      els.updateBtn.style.display = "block";
      els.updateBtn.textContent = (I18N.updTo || "Update to {v}").replace("{v}", versionLabel(releaseTag));
      if (els.verWrap && els.verNew) {
        els.verNew.textContent = versionLabel(releaseTag);
        latestVersionTag = releaseTag;
        els.verWrap.classList.add("has-update");
        els.verWrap.title = (I18N.updTitle || "Update available");
      }
      if (els.updateBanner && !updateDismissed) {
        els.updateBannerTitle.textContent = (I18N.updTitle || "Update available");
        els.updateBannerSub.textContent = `${versionLabel(localVersion)} → ${versionLabel(releaseTag)}`;
        els.updateBanner.classList.add("show");
      }
    } else {
      els.updateStatus.textContent = (I18N.updLatest || "You're on the latest version ({v})").replace("{v}", versionLabel(localVersion));
      els.updateStatus.classList.remove("upd");
      els.updateBtn.style.display = "none";
      if (els.verWrap) { els.verWrap.classList.remove("has-update"); els.verWrap.title = ""; }
      if (els.updateBanner) els.updateBanner.classList.remove("show");
    }
  }

  async function checkForUpdates(force) {
    const now = Date.now();
    const cached = await getCachedUpdateInfo();
    if (!force && cached && cached.checkedAt && now - cached.checkedAt < 1000 * 60 * 60) {
      applyUpdateUI(cached.tag);
      return;
    }
    setUpdateStatus("updChecking");
    try {
      const response = await fetch(GITHUB_RELEASE_API, {
        headers: {
          Accept: "application/vnd.github+json",
        },
      });
      if (!response.ok) throw new Error(`GitHub release check failed (${response.status})`);
      const data = await response.json();
      const marker = /<!--\s*firefox-build-version:([0-9]+(?:\.[0-9]+){1,3})\s*-->/.exec(String(data?.body || ""));
      const fallbackTag = String(data?.tag_name || "").trim();
      const tag = marker
        ? marker[1]
        : /^\d+(?:\.\d+){1,3}$/.test(fallbackTag)
          ? fallbackTag
          : "";
      if (!tag) throw new Error("GitHub release version missing");
      await setCachedUpdateInfo({
        tag,
        checkedAt: now,
      });
      applyUpdateUI(tag);
    } catch (_error) {
      if (cached?.tag) {
        applyUpdateUI(cached.tag);
      } else {
        setUpdateStatus("updFailed");
      }
    }
  }

  function detectStandalonePage() {
    if (location.hash) return Promise.resolve(true);
    return new Promise((resolve) => {
      if (!chrome?.tabs?.getCurrent) {
        resolve(false);
        return;
      }
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(!!value);
      };
      try {
        const maybePromise = chrome.tabs.getCurrent((tab) => {
          void chrome.runtime?.lastError;
          finish(tab);
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then((tab) => finish(tab)).catch(() => finish(false));
        }
      } catch (_error) {
        finish(false);
      }
    });
  }

  function openOptionsPanel(panelId) {
    const hash = hashForPanel(panelId);
    const url = chrome?.runtime?.getURL
      ? chrome.runtime.getURL(`popup.html${hash ? `#${hash}` : ""}`)
      : `popup.html${hash ? `#${hash}` : ""}`;
    if (chrome?.tabs?.create) {
      chrome.tabs.create({ url });
      return;
    }
    window.open(url, "_blank", "noopener");
  }

  function hashForPanel(panelId) {
    const name = String(panelId || "").replace(/^panel/, "");
    return name ? name.charAt(0).toLowerCase() + name.slice(1) : "";
  }

  function resetStageScroll() {
    const stage = document.querySelector(".stage");
    if (stage) {
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
    }
    if (document.scrollingElement) {
      document.scrollingElement.scrollLeft = 0;
      document.scrollingElement.scrollTop = 0;
    }
  }

  function closeAllPanels() {
    document.querySelectorAll(".view-panel.open").forEach((panel) => panel.classList.remove("open"));
  }

  function openPanel(panelId, options = {}) {
    const panel = document.getElementById(panelId);
    if (!panel || !panel.classList.contains("view-panel")) return false;
    if (options.instant) panel.classList.add("instant");
    closeAllPanels();
    panel.classList.add("open");
    resetStageScroll();
    if (options.instant) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => panel.classList.remove("instant"));
      });
    }
    if (options.syncHash && standalone) {
      const nextHash = `#${encodeURIComponent(hashForPanel(panelId))}`;
      if (location.hash !== nextHash) {
        history.replaceState(null, "", `${location.pathname}${location.search}${nextHash}`);
      }
    }
    return true;
  }

  function dismissPanels() {
    closeAllPanels();
    resetStageScroll();
    if (standalone && location.hash) {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  }

  function panelIdFromHash() {
    if (!location.hash) return "";
    let raw = "";
    try {
      raw = decodeURIComponent(location.hash.slice(1));
    } catch (_error) {
      raw = "";
    }
    if (!raw) return "";
    const candidate = `panel${raw.charAt(0).toUpperCase()}${raw.slice(1)}`;
    const panel = document.getElementById(candidate);
    return panel && panel.classList.contains("view-panel") ? candidate : "";
  }

  function syncPanelWithHash() {
    if (!standalone) return;
    const id = panelIdFromHash();
    if (id) openPanel(id, { instant: true });
    else {
      closeAllPanels();
      resetStageScroll();
    }
  }

  function openLink(url) {
    if (!url) return;
    if (chrome?.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  async function refreshCacheCount() {
    if (!els.cacheCount) return;
    const response = await sendRuntimeMessage({ type: "bte:cacheStats" });
    const stats = response && response.ok ? response : {};
    lastCacheCount = Number.isFinite(stats.count) ? stats.count : 0;
    lastCacheBytes = Number.isFinite(stats.bytes) ? stats.bytes : 0;
    lastCacheMaxEntries = Number.isFinite(stats.maxEntries) ? stats.maxEntries : 80000;
    lastCacheMaxBytes = Number.isFinite(stats.maxBytes) ? stats.maxBytes : 10 * 1024 * 1024;
    renderCacheUsage();
  }

  buildLanguageSelect();
  buildLanguageDropdown();
  render(settings);
  if (standalone) syncPanelWithHash();
  window.addEventListener("hashchange", () => {
    if (standalone) syncPanelWithHash();
  });
  window.addEventListener("load", () => {
    resetStageScroll();
    if (standalone) syncPanelWithHash();
  });
  if (els.aboutVersion) els.aboutVersion.textContent = localVersion;
  if (els.installSource) els.installSource.textContent = detectInstallSource();
  checkForUpdates();
  refreshCacheCount();
  refreshEngineStatus();
  refreshPageHint();
  refreshShortcutHint();
  setInterval(refreshEngineStatus, 3000);
  if (chrome?.storage?.onChanged && window.BTE?.CacheStore) {
    let cacheRefresh = null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !Object.keys(changes).some(window.BTE.CacheStore.isCacheKey)) return;
      clearTimeout(cacheRefresh);
      cacheRefresh = setTimeout(refreshCacheCount, 300);
    });
  }

  settingsManager.onChange((next) => {
    render(next);
  });

  els.serviceList?.addEventListener("dragover", (event) => {
    if (!draggedService || draggedService.item === event.target.closest?.(".service-item")) return;
    const items = Array.from(els.serviceList.querySelectorAll(".service-item"));
    const last = items[items.length - 1];
    if (!last || draggedService.item === last) return;
    const rect = last.getBoundingClientRect();
    if (event.clientY > rect.bottom) {
      event.preventDefault();
      els.serviceList.appendChild(draggedService.item);
    }
  });
  els.glossaryList?.addEventListener("dragover", (event) => {
    if (!draggedGlossary || draggedGlossary.item === event.target.closest?.(".glossary-item")) return;
    const items = Array.from(els.glossaryList.querySelectorAll(".glossary-item"));
    const last = items[items.length - 1];
    if (!last || draggedGlossary.item === last) return;
    const rect = last.getBoundingClientRect();
    if (event.clientY > rect.bottom) {
      event.preventDefault();
      els.glossaryList.appendChild(draggedGlossary.item);
    }
  });

  els.enableBtn.addEventListener("click", () => persist({ enabled: !settings.enabled }));
  els.languageSelect.addEventListener("change", () => {
    const targetLanguage = els.languageSelect.value;
    languageManager.switchLanguage(targetLanguage);
    persist({ targetLanguage });
  });
  els.deeplEndpoint.addEventListener("change", () => {
    persist({ deepl: { endpointMode: els.deeplEndpoint.value } });
  });
  els.deeplKey.addEventListener("change", () => {
    persist({ deepl: { apiKey: els.deeplKey.value.trim() } });
  });
  els.optimizeUsage.addEventListener("change", () => {
    persist({ optimizeUsage: els.optimizeUsage.checked });
  });
  els.azureApiKey.addEventListener("change", () => {
    persist({ azure: { apiKey: els.azureApiKey.value.trim() } });
  });
  els.azureRegion.addEventListener("change", () => {
    persist({ azure: { region: els.azureRegion.value.trim() } });
  });
  els.baiduAppid.addEventListener("change", () => {
    persist({ baidu: { appid: els.baiduAppid.value.trim() } });
  });
  els.baiduSecret.addEventListener("change", () => {
    persist({ baidu: { secret: els.baiduSecret.value.trim() } });
  });
  els.baiduPlan.addEventListener("change", () => {
    persist({ baidu: { plan: els.baiduPlan.value } });
  });
  els.youdaoAppKey.addEventListener("change", () => {
    persist({ youdao: { appKey: els.youdaoAppKey.value.trim() } });
  });
  els.youdaoAppSecret.addEventListener("change", () => {
    persist({ youdao: { appSecret: els.youdaoAppSecret.value.trim() } });
  });
  els.papagoClientId.addEventListener("change", () => {
    persist({ papago: { clientId: els.papagoClientId.value.trim() } });
  });
  els.papagoClientSecret.addEventListener("change", () => {
    persist({ papago: { clientSecret: els.papagoClientSecret.value.trim() } });
  });

  els.bilingualPage.addEventListener("change", () => persist({ bilingual: { page: els.bilingualPage.value } }));
  els.bilingualComments.addEventListener("change", () =>
    persist({ bilingual: { comments: els.bilingualComments.value } })
  );
  els.bilingualDynamic.addEventListener("change", () =>
    persist({ bilingual: { dynamic: els.bilingualDynamic.value } })
  );
  els.bilingualDanmaku.addEventListener("change", () =>
    persist({ bilingual: { danmaku: els.bilingualDanmaku.value } })
  );
  els.bilingualCaptions.addEventListener("change", () =>
    persist({ bilingual: { captions: els.bilingualCaptions.value } })
  );

  els.bilingualBtn.addEventListener("click", () => {
    const anyBilingual = BILINGUAL_AREAS.some(
      (area) => (settings.bilingual?.[area] || "off") !== "off"
    );
    const mode = anyBilingual ? "off" : "stacked";
    persist({
      bilingual: { page: mode, comments: mode, dynamic: mode, danmaku: mode, captions: mode },
    });
  });

  document.querySelectorAll("[data-open]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const panelId = btn.dataset.open;
      if (openPanel(panelId, { syncHash: standalone }) && panelId === "panelSettings") refreshCacheCount();
    })
  );
  document.querySelectorAll("[data-close]").forEach((btn) =>
    btn.addEventListener("click", () => {
      dismissPanels();
    })
  );

  els.areaPage.addEventListener("change", () => persist({ areas: { page: els.areaPage.checked } }));
  els.areaComments.addEventListener("change", () => persist({ areas: { comments: els.areaComments.checked } }));
  els.areaDynamic.addEventListener("change", () => persist({ areas: { dynamic: els.areaDynamic.checked } }));
  els.areaDanmaku.addEventListener("change", () => persist({ areas: { danmaku: els.areaDanmaku.checked } }));
  els.areaCaptions.addEventListener("change", () => persist({ areas: { captions: els.areaCaptions.checked } }));
  els.areaCreatorPages.addEventListener("change", () =>
    persist({ areas: { creatorPages: els.areaCreatorPages.checked } })
  );

  els.cacheEnabled.addEventListener("change", () => persist({ cache: { enabled: els.cacheEnabled.checked } }));
  els.blurCaptionToggle?.addEventListener("change", () =>
    persist({ learn: { blurCaption: els.blurCaptionToggle.checked } })
  );
  els.properNounsToggle?.addEventListener("change", () =>
    persist({ learn: { properNouns: els.properNounsToggle.checked } })
  );
  els.glossaryToggle?.addEventListener("change", () => {
    if (els.glossaryToggle.disabled) return;
    persist({ learn: { glossary: els.glossaryToggle.checked } });
  });
  els.fitTextToggle?.addEventListener("change", () =>
    persist({ learn: { fitText: els.fitTextToggle.checked } })
  );
  els.glossaryImportBtn?.addEventListener("click", () => {
    if (!standalone) {
      openOptionsPanel("panelGlossaries");
      return;
    }
    els.glossaryFileInput?.click();
  });
  els.glossaryBrowseBtn?.addEventListener("click", () => openLink(`${REPO_URL}/tree/main/glossaries`));
  els.glossaryFileInput?.addEventListener("change", async () => {
    const files = Array.from(els.glossaryFileInput.files || []);
    els.glossaryFileInput.value = "";
    await importGlossaryFiles(files);
  });
  els.hoverTranslateToggle?.addEventListener("change", () =>
    persist({ learn: { hoverTranslate: els.hoverTranslateToggle.checked } })
  );
  els.excludeSelectorsInput?.addEventListener("change", () => {
    const excludeSelectors = els.excludeSelectorsInput.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    persist({ excludeSelectors });
  });
  els.darkModeToggle.addEventListener("change", () => persist({ darkMode: els.darkModeToggle.checked }));

  els.clearCacheBtn.addEventListener("click", async () => {
    await sendRuntimeMessage({ type: "bte:cacheClear" });
    sendToBiliTabs({ type: "bte:clearCache" });
    lastCacheCount = 0;
    lastCacheBytes = 0;
    renderCacheUsage();
    showHint(I18N.hintCacheCleared || "Cache cleared");
  });

  els.githubBtn.addEventListener("click", () => openLink(REPO_URL));
  els.docsBtn.addEventListener("click", () => openLink(`${REPO_URL}#readme`));
  els.updateBtn.addEventListener("click", () => openLink(GITHUB_RELEASE_PAGE));
  els.verNew?.addEventListener("click", () => openLink(GITHUB_RELEASE_PAGE));
  els.updateBannerGo?.addEventListener("click", () => openLink(GITHUB_RELEASE_PAGE));
  els.updateBannerClose?.addEventListener("click", () => {
    updateDismissed = true;
    els.updateBanner.classList.remove("show");
  });
  document.getElementById("errModalClose")?.addEventListener("click", closeErrorModal);
  document.getElementById("errModal")?.addEventListener("click", (event) => {
    if (event.target && event.target.id === "errModal") closeErrorModal();
  });
  document.getElementById("errModalCopy")?.addEventListener("click", async () => {
    const text = [
      document.getElementById("errModalMsg")?.textContent,
      document.getElementById("errModalCode")?.textContent,
    ].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      showHint(I18N.errCopied || "Copied");
    } catch (_error) {
    }
  });

  els.checkUpdatesBtn?.addEventListener("click", async () => {
    showHint(I18N.updChecking || "Checking for updates");
    await checkForUpdates(true);
    const cached = await getCachedUpdateInfo();
    if (cached?.tag && compareVersions(cached.tag, localVersion) <= 0) {
      showHint(I18N.updUpToDate || "Up to date");
    }
  });
});
