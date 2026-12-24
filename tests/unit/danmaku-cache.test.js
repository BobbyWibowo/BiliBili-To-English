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
  it("applies persistent cache hits immediately and starts misses without throttling", async () => {
    let cacheOnlyCalls = 0;
    let resolveMiss = null;
    const { dom } = createDanmakuDom((texts, options) => {
      if (options.cacheOnly) {
        cacheOnlyCalls += 1;
        return texts.map((text) =>
          text === "缓存弹幕"
            ? { translation: "Cached danmaku", fromCache: true }
            : { translation: null, fromCache: false }
        );
      }
      return new Promise((resolve) => {
        resolveMiss = () =>
          resolve(texts.map(() => ({ translation: "Translated danmaku", fromCache: false })));
      });
    });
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
    expect(dom.danmakuBusy).toBe(true);
    expect(dom.danmakuJobs).toHaveLength(0);
    resolveMiss();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(missNode.nodeValue).toBe("Translated danmaku");
    expect(dom.danmakuBusy).toBe(false);
  });

  it("skips cache preflight and starts the batch immediately when caching is disabled", async () => {
    let calls = 0;
    let cacheOnlyCalls = 0;
    const { dom, settings } = createDanmakuDom(async (texts, options) => {
      calls += 1;
      if (options.cacheOnly) cacheOnlyCalls += 1;
      return texts.map(() => ({ translation: "Translated danmaku", fromCache: false }));
    });
    settings.cache.enabled = false;
    const parent = document.createElement("div");
    const node = document.createTextNode("新弹幕");
    parent.appendChild(node);
    document.body.appendChild(parent);
    dom.processTextNode(node);
    await dom.processQueuedTranslations();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toBe(1);
    expect(cacheOnlyCalls).toBe(0);
    expect(node.nodeValue).toBe("Translated danmaku");
    expect(dom.danmakuJobs).toHaveLength(0);
  });

  it("retains overflow jobs and pumps the next batch immediately after completion", async () => {
    const { dom } = createDanmakuDom(async () => []);
    const batches = [];
    let releaseFirst = null;
    dom.runJobs = (batch) => {
      batches.push(batch.map((job) => job.source));
      if (batches.length === 1) {
        return new Promise((resolve) => {
          releaseFirst = resolve;
        });
      }
      return Promise.resolve();
    };
    const jobs = [];
    for (let i = 0; i < 65; i += 1) {
      const parent = document.createElement("div");
      const node = document.createTextNode(`弹幕${i}`);
      parent.appendChild(node);
      document.body.appendChild(parent);
      jobs.push({ node, source: `弹幕${i}`, queuedAt: Date.now() });
    }
    dom.danmakuJobs = jobs;
    const started = Date.now();
    dom.pumpDanmaku();
    expect(batches[0]).toHaveLength(60);
    expect(batches[0][0]).toBe("弹幕5");
    expect(dom.danmakuJobs.map((job) => job.source)).toEqual([
      "弹幕0", "弹幕1", "弹幕2", "弹幕3", "弹幕4",
    ]);
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(batches).toHaveLength(2);
    expect(batches[1]).toEqual(["弹幕0", "弹幕1", "弹幕2", "弹幕3", "弹幕4"]);
    expect(Date.now() - started).toBeLessThan(500);
    expect(dom.danmakuJobs).toHaveLength(0);
  });
});
