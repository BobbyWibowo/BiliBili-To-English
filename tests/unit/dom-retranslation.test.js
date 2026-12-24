import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDom(peekCached, extra = {}) {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { hoyoverseGlossary: true, fitText: false },
  };
  const translationManager = {
    peekCached,
    translateMany: async () => [],
    onNameResolved: () => () => {},
    batchItemLimit: () => 25,
    ...extra,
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
  dom.detectArea = () => "page";
  dom.isAreaEnabled = () => true;
  dom.isLikelyTagElement = () => false;
  dom.localizeRelativeTime = () => null;
  dom.recordSpacingParent = () => {};
  dom.dispatchTranslations = () => {};
  dom.applyTextMode = (node, state, source, translation) => {
    node.nodeValue = translation;
    state.applied = true;
    state.injectedValue = translation;
  };
  dom.removeBilingualNode = (state) => {
    state.injectedValue = "";
  };
  return { dom, settings, translationManager };
}

function attrBucket(element, source, applied, requestId = 5) {
  return {
    original: { title: source },
    requestIds: { title: requestId },
    inflight: { title: `en::${source}` },
    applied: { title: applied },
    lastSource: { title: source },
    lastLanguage: { title: "en" },
    lastRevision: {},
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("DomTranslator glossary retranslation races", () => {
  it("retranslates applied attributes on a forced glossary refresh and invalidates stale requests", () => {
    const element = document.createElement("div");
    element.setAttribute("title", "胡桃");
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: "Hu Tao", fromCache: false }));
    dom.attrState.set(element, attrBucket(element, "胡桃", "Old translation"));

    dom.retranslateFromSavedOriginals(true);

    expect(element.getAttribute("title")).toBe("Hu Tao");
    const bucket = dom.attrState.get(element);
    expect(bucket.requestIds.title).toBe(6);
    expect(bucket.inflight.title).toBe("");
    expect(dom.attrJobs).toHaveLength(0);

    dom.applyAttrResult(
      { element, attr: "title", source: "胡桃", language: "en", requestId: 5 },
      "Stale translation",
      true
    );
    expect(element.getAttribute("title")).toBe("Hu Tao");
  });

  it("invalidates older text jobs when a forced refresh applies a quick cached result", () => {
    const element = document.createElement("div");
    const node = document.createTextNode("胡桃");
    element.appendChild(node);
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: "Hu Tao", fromCache: false }));
    const state = {
      original: "胡桃",
      lastSource: "胡桃",
      lastLanguage: "en",
      lastMode: "off",
      applied: true,
      injectedValue: "Old translation",
      requestId: 5,
      inflightSig: "",
    };
    dom.textState.set(node, state);

    dom.retranslateFromSavedOriginals(true);

    expect(node.nodeValue).toBe("Hu Tao");
    expect(state.requestId).toBe(6);

    dom.applyTextResult(
      { node, source: "胡桃", language: "en", mode: "off", requestId: 5 },
      "Stale translation",
      true
    );
    expect(node.nodeValue).toBe("Hu Tao");
  });

  it("processes attribute mutations directly without queuing subtree walks", async () => {
    const parent = document.createElement("div");
    parent.setAttribute("title", "胡桃");
    const child = document.createElement("span");
    child.textContent = "胡桃";
    parent.appendChild(child);
    document.body.appendChild(parent);
    const { dom } = createDom(() => ({ translation: null, fromCache: false }));

    const queued = [];
    dom.queueNode = (node) => queued.push(node);
    dom.scheduleFlush = () => {};
    dom.handleMutations([{ type: "attributes", target: parent }]);
    expect(queued).toHaveLength(0);
    expect(dom.pendingAttrTargets.has(parent)).toBe(true);

    let processedNodes = 0;
    dom.processNode = () => {
      processedNodes += 1;
    };
    const processedAttrs = [];
    dom.processAttributes = (element) => processedAttrs.push(element);
    await dom.flush();
    expect(processedNodes).toBe(0);
    expect(processedAttrs).toEqual([parent]);

    dom.handleMutations([{ type: "characterData", target: child.firstChild }]);
    expect(queued).toEqual([child.firstChild]);
  });

  it("synthesizes translated trending link titles only while translations are enabled", () => {
    const container = document.createElement("div");
    container.className = "bili-dyn-search-trendings";
    const list = document.createElement("div");
    list.className = "trending-list";
    container.appendChild(list);
    document.body.appendChild(container);
    const makeAnchor = (text) => {
      const anchor = document.createElement("a");
      anchor.className = "trending";
      const textChild = document.createElement("div");
      textChild.className = "text";
      textChild.textContent = text;
      anchor.appendChild(textChild);
      list.appendChild(anchor);
      return { anchor, node: textChild.firstChild };
    };

    const { dom, settings } = createDom((source) => ({
      translation: `EN:${source}`,
      fromCache: false,
    }));
    const first = makeAnchor("今年你在B站全勤了吗");
    dom.processTextNode(first.node);
    expect(first.anchor.getAttribute("title")).toBe("EN:今年你在B站全勤了吗");
    expect(first.node.nodeValue).toBe("EN:今年你在B站全勤了吗");
    first.node.nodeValue = "新话题";
    dom.processTextNode(first.node);
    expect(first.anchor.getAttribute("title")).toBe("EN:新话题");
    expect(first.node.nodeValue).toBe("EN:新话题");

    const siteTitled = makeAnchor("胡桃");
    siteTitled.anchor.setAttribute("title", "Site title");
    dom.processAttributes(siteTitled.anchor);
    expect(siteTitled.anchor.getAttribute("title")).toBe("EN:Site title");

    dom.restoreOriginals();
    expect(first.anchor.hasAttribute("title")).toBe(false);

    settings.enabled = false;
    const disabled = makeAnchor("胡桃");
    dom.processTextNode(disabled.node);
    dom.processAttributes(disabled.anchor);
    expect(disabled.anchor.hasAttribute("title")).toBe(false);
  });

  it("retranslates previously skipped nodes after the translation revision changes", () => {
    const element = document.createElement("div");
    const node = document.createTextNode("Old");
    element.appendChild(node);
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: "New", fromCache: false }));
    const state = {
      original: "胡桃",
      lastSource: "胡桃",
      lastLanguage: "en",
      lastMode: "off",
      lastRevision: 0,
      applied: true,
      injectedValue: "Old",
      requestId: 1,
      inflightSig: "",
    };
    dom.textState.set(node, state);
    dom.translationRevision = 1;
    dom.isAreaEnabled = () => false;
    dom.retranslateFromSavedOriginals(true);
    expect(node.nodeValue).toBe("Old");
    expect(state.lastRevision).toBe(0);

    dom.isAreaEnabled = () => true;
    dom.processTextNode(node);
    expect(node.nodeValue).toBe("New");
    expect(state.lastRevision).toBe(1);
  });

  it("respects lazy gating during glossary retranslation", () => {
    const element = document.createElement("div");
    const node = document.createTextNode("Old");
    element.appendChild(node);
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: null, fromCache: false }));
    const observed = [];
    dom.lazyObserver = {};
    dom.observeLazy = (el) => observed.push(el);
    dom.getPriorityBucket = () => 0;
    const state = {
      original: "胡桃",
      lastSource: "胡桃",
      lastLanguage: "en",
      lastMode: "off",
      lastRevision: 0,
      applied: true,
      injectedValue: "Old",
      requestId: 1,
      inflightSig: "",
    };
    dom.textState.set(node, state);
    dom.translationRevision = 1;
    dom.retranslateFromSavedOriginals(true);
    expect(node.nodeValue).toBe("Old");
    expect(observed).toEqual([element]);
    expect(dom.textJobs).toHaveLength(0);
  });

  it("retranslates attributes when the translation revision changes", () => {
    const element = document.createElement("div");
    element.setAttribute("title", "Old");
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: "Hu Tao", fromCache: false }));
    const bucket = attrBucket(element, "胡桃", "Old");
    bucket.lastRevision.title = 0;
    dom.attrState.set(element, bucket);
    dom.translationRevision = 1;
    dom.processAttributes(element);
    expect(element.getAttribute("title")).toBe("Hu Tao");
    expect(bucket.lastRevision.title).toBe(1);
  });

  it("refreshes the page title and iframe overlays on forced settings changes", async () => {
    const { dom } = createDom(() => ({ translation: null, fromCache: true }));
    dom.translationManager.translate = async (text) => ({ translation: `T:${text}` });
    document.title = "旧标题";
    dom.titleOriginal = "旧标题";
    dom.titleInjected = "Old translation";
    document.title = "Old translation";
    dom.translatePageTitle(true);
    await Promise.resolve();
    expect(document.title).toBe("T:旧标题");

    const iframe = document.createElement("iframe");
    const overlay = document.createElement("div");
    overlay.setAttribute("data-bte-label", "嵌入内容");
    overlay.textContent = "Old overlay";
    iframe.appendChild(overlay);
    document.body.appendChild(iframe);
    dom.iframeOverlays.set(iframe, overlay);
    dom.refreshIframeOverlays();
    await Promise.resolve();
    expect(overlay.textContent).toBe("T:嵌入内容");
  });

  it("restores original attributes on negative-cache refreshes and final null results", () => {
    const element = document.createElement("div");
    element.setAttribute("title", "Hu Tao");
    document.body.appendChild(element);
    const { dom } = createDom(() => ({ translation: null, fromCache: true }));
    const negativeBucket = attrBucket(element, "胡桃", "Hu Tao", 5);
    dom.attrState.set(element, negativeBucket);

    dom.retranslateFromSavedOriginals(true);
    expect(element.getAttribute("title")).toBe("胡桃");
    expect(negativeBucket.applied.title).toBe("");
    expect(negativeBucket.requestIds.title).toBe(6);

    negativeBucket.applied.title = "Hu Tao";
    element.setAttribute("title", "Hu Tao");
    dom.applyAttrResult(
      { element, attr: "title", source: "胡桃", language: "en", requestId: 6 },
      null,
      true
    );
    expect(element.getAttribute("title")).toBe("胡桃");
    expect(negativeBucket.applied.title).toBe("");
  });
});
