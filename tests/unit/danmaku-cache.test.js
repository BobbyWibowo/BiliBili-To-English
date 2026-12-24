import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDanmakuDom(translateMany) {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { hoyoverseGlossary: false, fitText: false, hoverTranslate: false },
    cache: { enabled: true },
  };
  const translationManager = {
    peekCached: () => ({ translation: null, fromCache: false }),
    translateMany,
    onNameResolved: () => () => {},
    batchItemLimit: () => 25,
  };
  const dom = new window.BTE.DomTranslator(translationManager, {
    async initialize() {
      return settings;
    },
    onChange() {
      return () => {};
    },
  });
  dom.settings = settings;
  dom.running = true;
  dom.shouldSkipElement = () => false;
  dom.shouldSkipText = () => false;
  dom.detectArea = () => "danmaku";
  dom.isAreaEnabled = () => true;
  dom.isLikelyTagElement = () => false;
  dom.getPriorityBucket = () => 2;
  dom.recordSpacingParent = () => {};
  dom.dispatchTranslations = () => {};
  dom.queueOverflowFit = () => {};
  return { dom, settings };
}

afterEach(() => {
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("Danmaku cache preflight", () => {
  it("applies persistent cache hits immediately and leaves misses in the danmaku queue", async () => {
    let cacheOnlyCalls = 0;
    const { dom } = createDanmakuDom(async (texts, options) => {
      if (options.cacheOnly) cacheOnlyCalls += 1;
      return texts.map((text) =>
        options.cacheOnly && text === "缓存弹幕"
          ? { translation: "Cached danmaku", fromCache: true }
          : { translation: null, fromCache: false }
      );
    });
    dom.danmakuSentAt = Date.now();
    const cachedParent = document.createElement("div");
    const cachedNode = document.createTextNode("缓存弹幕");
    cachedParent.appendChild(cachedNode);
    const missParent = document.createElement("div");
    const missNode = document.createTextNode("新弹幕");
    missParent.appendChild(missNode);
    document.body.append(cachedParent, missParent);

    dom.processTextNode(cachedNode);
    dom.processTextNode(missNode);
    await dom.processQueuedTranslations();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(cacheOnlyCalls).toBe(1);
    expect(cachedNode.nodeValue).toBe("Cached danmaku");
    expect(missNode.nodeValue).toBe("新弹幕");
    expect(dom.danmakuJobs.map((job) => job.source)).toEqual(["新弹幕"]);
    if (dom.danmakuTimer) clearTimeout(dom.danmakuTimer);
    dom.danmakuTimer = null;
    dom.danmakuJobs = [];
  });

  it("does not preflight cache lookups when caching is disabled", async () => {
    let calls = 0;
    const { dom, settings } = createDanmakuDom(async () => {
      calls += 1;
      return [];
    });
    settings.cache.enabled = false;
    dom.danmakuSentAt = Date.now();
    const parent = document.createElement("div");
    const node = document.createTextNode("新弹幕");
    parent.appendChild(node);
    document.body.appendChild(parent);
    dom.processTextNode(node);
    await dom.processQueuedTranslations();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toBe(0);
    expect(dom.danmakuJobs).toHaveLength(1);
    if (dom.danmakuTimer) clearTimeout(dom.danmakuTimer);
    dom.danmakuTimer = null;
    dom.danmakuJobs = [];
  });
});
