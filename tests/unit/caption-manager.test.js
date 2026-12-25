import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve(process.cwd(), "captions/CaptionManager.js"), "utf8");
const managers = [];

function createManager({ peekCached, translateMany, settings } = {}) {
  window.BTE = {};
  new Function("window", source)(window);
  const baseSettings = settings || {
    enabled: true,
    targetLanguage: "en",
    engine: "google",
    areas: { captions: true },
    learn: { glossary: false },
    bilingual: { captions: "off" },
  };
  const translationManager = {
    peekCached: peekCached || (() => ({ translation: null, fromCache: true })),
    translateMany: translateMany || (async () => []),
    normalizeText: (text) =>
      String(text || "")
        .replace(/\r/g, "")
        .split("\n")
        .map((part) => part.trim().replace(/\s+/g, " "))
        .filter(Boolean)
        .join("\n"),
    preprocessInputText: (text) => String(text || ""),
  };
  const manager = new window.BTE.CaptionManager(translationManager, {
    async initialize() {
      return baseSettings;
    },
    onChange() {
      return () => {};
    },
  });
  manager.settings = baseSettings;
  managers.push(manager);
  return { manager, settings: baseSettings };
}

afterEach(() => {
  vi.useRealTimers();
  for (const manager of managers) {
    if (manager.partialRefreshTimer) {
      if (manager.partialRefreshIsFrame && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(manager.partialRefreshTimer);
      } else {
        clearTimeout(manager.partialRefreshTimer);
      }
    }
    manager.partialRefreshTimer = null;
    manager.unbindVideoSignals();
  }
  managers.length = 0;
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("CaptionManager cache identity, seeding, and reset safety", () => {
  it("includes glossary state and cache epoch in video cache identity", () => {
    const { manager, settings } = createManager();
    const off = manager.buildVideoCacheKey({ key: "video" });
    settings.learn.glossary = true;
    settings.glossaryRevision = "rev-a";
    const on = manager.buildVideoCacheKey({ key: "video" });
    expect(on).not.toBe(off);
    settings.glossaryRevision = "rev-b";
    const updated = manager.buildVideoCacheKey({ key: "video" });
    expect(updated).not.toBe(on);

    manager.clearVideoCaches();
    const afterClear = manager.buildVideoCacheKey({ key: "video" });
    expect(afterClear).not.toBe(updated);
  });

  it("clears the video watch interval when rebinding and unbinding signals", () => {
    vi.useFakeTimers();
    const { manager } = createManager();
    manager.running = true;
    manager.bindVideoSignals();
    manager.bindVideoSignals();
    expect(vi.getTimerCount()).toBe(1);
    manager.unbindVideoSignals();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses zh-CN source language for caption cache seeding, refill, and quick lookup", async () => {
    const calls = [];
    const { manager } = createManager({
      peekCached: (text, options) => {
        calls.push({ text, options });
        return { translation: "Hello", fromCache: true };
      },
    });
    manager.running = true;
    manager.currentVideoCacheKey = "key";
    const payload = {
      context: null,
      map: new Map(),
      timed: [{ original: "你好", from: 0, to: 5, translated: null }],
      groups: [{ text: "你好", lines: ["你好"], from: 0, to: 5 }],
      groupOf: new Map(),
      sourceSet: new Set(["你好"]),
      createdAt: Date.now(),
    };
    manager.lastCaptionSeenAt = Date.now();
    manager.seedFromCache(payload);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.options.sourceLanguage === "zh-CN")).toBe(true);

    calls.length = 0;
    payload.map.clear();
    manager.currentSubtitleData = payload;
    await manager.refillCaptionBuffer("key", payload, { focusLine: "你好" });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.options.sourceLanguage === "zh-CN")).toBe(true);

    const quickCalls = [];
    const quickHarness = createManager({
      peekCached: (_text, options) => {
        quickCalls.push(options);
        return quickCalls.length === 1
          ? { translation: null, fromCache: true }
          : { translation: "Hello", fromCache: true };
      },
    });
    quickHarness.manager.running = true;
    quickHarness.manager.resolveTranslationForLine = () => null;
    quickHarness.manager.noteCaptionMiss = () => {};
    quickHarness.manager.isSafeCaptionTextElement = () => true;
    const element = document.createElement("div");
    element.textContent = "你好";
    document.body.appendChild(element);
    quickHarness.manager.applyToCaptionElement(element);
    expect(quickCalls).toHaveLength(2);
    expect(quickCalls[0].sourceLanguage).toBe("zh-CN");
    expect(quickCalls[1].sourceLanguage).toBeUndefined();
    expect(element.textContent).toBe("Hello");
  });

  it("drops stale fallback results after reset and preserves new pending tokens", async () => {
    const resolvers = [];
    const { manager } = createManager({
      translateMany: () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    });
    const key = "en::你好";
    const oldPayload = { context: null, map: new Map(), timed: [], createdAt: Date.now() };
    manager.currentSubtitleData = oldPayload;
    manager.currentVideoCacheKey = "key";
    manager.queueFallbackCaptionTranslation("你好");
    const oldToken = manager.fallbackPending.get(key);
    expect(oldToken).toBeTruthy();

    manager.clearVideoCaches();
    const newPayload = { context: null, map: new Map(), timed: [], createdAt: Date.now() };
    manager.currentSubtitleData = newPayload;
    manager.currentVideoCacheKey = "key";
    manager.queueFallbackCaptionTranslation("你好");
    const newToken = manager.fallbackPending.get(key);
    expect(newToken).toBeTruthy();
    expect(newToken).not.toBe(oldToken);

    resolvers[0]([{ translation: "Old" }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(newPayload.map.has("你好")).toBe(false);
    expect(manager.fallbackPending.get(key)).toBe(newToken);

    resolvers[1]([{ translation: "New" }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(newPayload.map.get("你好")).toBe("New");
    expect(manager.fallbackPending.has(key)).toBe(false);
  });
});

describe("CaptionManager optimize usage scheduling", () => {
  const baseSettings = () => ({
    enabled: true,
    targetLanguage: "en",
    enabledServices: ["deepl", "google"],
    serviceOrder: ["deepl", "google", "microsoft", "yandex", "baidu", "youdao", "papago"],
    optimizeUsage: true,
    areas: { captions: true },
    learn: { glossary: false },
    bilingual: { captions: "off" },
    deepl: { apiKey: "test-key", endpointMode: "auto" },
    baidu: { appid: "", secret: "" },
    youdao: { appKey: "", appSecret: "" },
    papago: { clientId: "", clientSecret: "" },
  });

  it("caps the caption lookahead only when the shared option is on and a paid service is enabled", () => {
    const { manager, settings } = createManager({ settings: baseSettings() });
    const play = { time: 0, rate: 1, paused: false, hidden: false };
    expect(manager.primaryServiceName()).toBe("deepl");
    expect(manager.isUsageOptimized()).toBe(true);
    expect(manager.aheadHorizonSeconds(play)).toBe(20);
    expect(manager.aheadHorizonSeconds({ ...play, paused: true })).toBe(15);

    settings.optimizeUsage = false;
    expect(manager.isUsageOptimized()).toBe(false);
    expect(manager.aheadHorizonSeconds(play)).toBe(50);

    manager.settings = { ...baseSettings(), enabledServices: ["google"] };
    expect(manager.isUsageOptimized()).toBe(false);
    expect(manager.aheadHorizonSeconds(play)).toBe(50);

    manager.settings = { ...baseSettings(), enabledServices: ["google", "deepl"] };
    expect(manager.primaryServiceName()).toBe("google");
    expect(manager.isUsageOptimized()).toBe(true);
    expect(manager.aheadHorizonSeconds(play)).toBe(20);

    manager.settings = {
      ...baseSettings(),
      enabledServices: ["google", "azure"],
      azure: { apiKey: "azure-key", region: "" },
    };
    expect(manager.isUsageOptimized()).toBe(true);
    expect(manager.aheadHorizonSeconds(play)).toBe(20);

    manager.settings = {
      ...baseSettings(),
      enabledServices: ["google", "deepl"],
      deepl: { apiKey: "", endpointMode: "auto" },
    };
    expect(manager.isUsageOptimized()).toBe(true);
  });

  it("changes caption cache identity when enabled service order changes", () => {
    const { manager, settings } = createManager({ settings: baseSettings() });
    const before = manager.buildVideoCacheKey({ key: "video" });
    manager.settings = { ...settings, enabledServices: ["google", "deepl"] };
    const after = manager.buildVideoCacheKey({ key: "video" });
    expect(after).not.toBe(before);
  });
});
