import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDanmakuDom(translateMany) {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { glossary: false, fitText: false, hoverTranslate: false },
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
    expect(batches[0][0]).toBe("弹幕0");
    expect(dom.danmakuJobs.map((job) => job.source)).toEqual([
      "弹幕60", "弹幕61", "弹幕62", "弹幕63", "弹幕64",
    ]);
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(batches).toHaveLength(2);
    expect(batches[1]).toEqual(["弹幕60", "弹幕61", "弹幕62", "弹幕63", "弹幕64"]);
    expect(Date.now() - started).toBeLessThan(500);
    expect(dom.danmakuJobs).toHaveLength(0);
  });

  it("applies cached attribute danmaku jobs during preflight", async () => {
    const { dom } = createDanmakuDom(async (texts) =>
      texts.map(() => ({ translation: "Translated Title", fromCache: true }))
    );
    const element = document.createElement("div");
    element.setAttribute("title", "缓存标题");
    document.body.appendChild(element);
    dom.attrState.set(element, {
      original: { title: "缓存标题" },
      requestIds: { title: 1 },
      inflight: { title: "en::缓存标题" },
      applied: {},
      lastSource: {},
      lastLanguage: {},
      lastRevision: {},
    });
    const job = {
      element,
      attr: "title",
      area: "danmaku",
      source: "缓存标题",
      language: "en",
      titleCase: true,
      priority: 2,
      requestId: 1,
      queuedAt: Date.now(),
      generation: dom.translationGeneration,
    };
    const remaining = await dom.preflightDanmakuCache([job]);
    expect(remaining).toEqual([]);
    expect(element.getAttribute("title")).toBe("Translated Title");
  });

  it("falls back to the normal queue when cache preflight times out", async () => {
    vi.useFakeTimers();
    try {
      const { dom } = createDanmakuDom(() => new Promise(() => {}));
      const batches = [];
      dom.runJobs = async (batch) => {
        batches.push(batch.map((job) => job.source));
      };
      const parent = document.createElement("div");
      const node = document.createTextNode("超时弹幕");
      parent.appendChild(node);
      document.body.appendChild(parent);
      const job = {
        node,
        source: "超时弹幕",
        queuedAt: Date.now(),
        generation: dom.translationGeneration,
      };
      dom.queueDanmakuJobs([job]);
      await vi.advanceTimersByTimeAsync(1600);
      expect(batches).toEqual([["超时弹幕"]]);
      expect(job.cachePreflighted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("discards in-flight and queued danmaku results after stop", async () => {
    const { dom } = createDanmakuDom(async (texts) =>
      texts.map((text) => ({ translation: "Translated", fromCache: false }))
    );
    const parent = document.createElement("div");
    const node = document.createTextNode("旧弹幕");
    parent.appendChild(node);
    document.body.appendChild(parent);
    dom.processTextNode(node);
    const job = dom.textJobs[0];
    const translated = dom.danmakuJobs.length;
    dom.danmakuJobs.push(job);
    dom.stop({ restore: true });
    expect(dom.danmakuJobs).toEqual([]);
    expect(dom.danmakuBusy).toBe(false);
    dom.running = true;
    dom.applyTextResult(job, "Old translation", true);
    expect(node.nodeValue).toBe("旧弹幕");
    expect(translated).toBe(0);
  });

  it("skips new danmaku processing while the document is hidden", () => {
    const { dom } = createDanmakuDom(async () => []);
    const original = Object.getOwnPropertyDescriptor(document, "hidden");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    try {
      const parent = document.createElement("div");
      const node = document.createTextNode("隐藏弹幕");
      parent.appendChild(node);
      document.body.appendChild(parent);
      dom.processTextNode(node);
      expect(dom.textJobs).toHaveLength(0);
    } finally {
      if (original) Object.defineProperty(document, "hidden", original);
      else delete document.hidden;
    }
  });

  it("skips duplicate cache lookup for jobs already checked by preflight", async () => {
    const calls = [];
    const { dom } = createDanmakuDom(async (texts, options) => {
      calls.push(options);
      return texts.map((text) => ({ translation: `T:${text}`, fromCache: false }));
    });
    const parent = document.createElement("div");
    const node = document.createTextNode("预检弹幕");
    parent.appendChild(node);
    document.body.appendChild(parent);
    dom.processTextNode(node);
    const job = dom.textJobs[0];
    job.cachePreflighted = true;
    await dom.runJobs([job]);
    expect(calls[0].skipCacheLookup).toBe(true);
    expect(node.nodeValue).toBe("T:预检弹幕");
  });
});
