import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDom({ excludeSelectors = [], hover = false, cached = null } = {}) {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    excludeSelectors,
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { glossary: true, fitText: false, hoverTranslate: hover },
  };
  const translationManager = {
    peekCached: () => cached || { translation: null, fromCache: false },
    translateMany: async () => [],
    translate: async (text) => ({ translation: `T:${text}` }),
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
  dom.compileExcludeSelectors();
  return { dom, settings };
}

function attrBucket(element, source, applied, requestId = 5) {
  return {
    original: { title: source },
    requestIds: { title: requestId },
    inflight: { title: `en::${source}` },
    applied: { title: applied },
    lastSource: { title: source },
    lastLanguage: { title: "en" },
    lastRevision: { title: 0 },
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("DomTranslator exclude selectors", () => {
  it("ignores invalid selectors and skips excluded elements, descendants, attributes, hover, and shadow roots", () => {
    const { dom } = createDom({ excludeSelectors: [".excluded", "invalid[", " .shadow-host ", ".excluded"], hover: true });
    expect(dom.excludeSelectors).toEqual([".excluded", ".shadow-host"]);

    const excluded = document.createElement("div");
    excluded.className = "excluded";
    const excludedText = document.createTextNode("胡桃");
    excluded.appendChild(excludedText);
    excluded.setAttribute("title", "胡桃");
    document.body.appendChild(excluded);

    const child = document.createElement("span");
    child.textContent = "原神";
    excluded.appendChild(child);

    const included = document.createElement("div");
    const includedText = document.createTextNode("胡桃");
    included.appendChild(includedText);
    document.body.appendChild(included);

    expect(dom.shouldSkipElement(excluded)).toBe(true);
    expect(dom.shouldSkipElement(child)).toBe(true);
    expect(dom.shouldSkipElement(included)).toBe(false);

    dom.processTextNode(excludedText);
    expect(dom.textJobs).toHaveLength(0);
    dom.processAttributes(excluded);
    expect(dom.attrState.has(excluded)).toBe(false);
    expect(dom.attrJobs).toHaveLength(0);

    dom.handleHover({ composedPath: () => [excluded], target: excluded });
    expect(dom.textJobs).toHaveLength(0);
    dom.handleHover({ composedPath: () => [included], target: included });
    expect(dom.textJobs).toHaveLength(1);

    const host = document.createElement("div");
    host.className = "shadow-host";
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const shadowChild = document.createElement("div");
    const shadowText = document.createTextNode("胡桃");
    shadowChild.appendChild(shadowText);
    shadow.appendChild(shadowChild);
    expect(dom.shouldSkipElement(shadowChild)).toBe(true);
    dom.textJobs = [];
    dom.processTextNode(shadowText);
    expect(dom.textJobs).toHaveLength(0);
  });

  it("restores translated text, attributes, timestamps, and iframe overlays when a selector is added", () => {
    const { dom, settings } = createDom({ cached: { translation: "Hu Tao", fromCache: false } });
    dom.syncHoverBinding = () => {};
    dom.queueFullRescan = () => {};

    const element = document.createElement("div");
    element.className = "excluded";
    element.setAttribute("title", "Hu Tao");
    const node = document.createTextNode("Hu Tao");
    element.appendChild(node);
    document.body.appendChild(element);

    const textState = {
      original: "胡桃",
      translation: "Hu Tao",
      injectedValue: "Hu Tao",
      lastSource: "胡桃",
      lastLanguage: "en",
      lastMode: "off",
      lastRevision: 0,
      applied: true,
      requestId: 5,
      inflightSig: "",
    };
    dom.textState.set(node, textState);
    const bucket = attrBucket(element, "胡桃", "Hu Tao", 5);
    dom.attrState.set(element, bucket);

    const timeElement = document.createElement("span");
    timeElement.textContent = "Jan 1, 2024";
    element.appendChild(timeElement);
    dom.timestampState.set(timeElement, {
      original: "2024-01-01",
      applied: "Jan 1, 2024",
      strict: true,
      lang: "en",
    });

    const iframe = document.createElement("iframe");
    element.appendChild(iframe);
    const overlay = document.createElement("div");
    overlay.textContent = "Embedded";
    dom.iframeOverlays.set(iframe, overlay);

    dom.updateSettings({ ...settings, excludeSelectors: [".excluded"] });

    expect(node.nodeValue).toBe("胡桃");
    expect(element.getAttribute("title")).toBe("胡桃");
    expect(timeElement.textContent).toBe("2024-01-01");
    expect(dom.timestampState.has(timeElement)).toBe(false);
    expect(dom.iframeOverlays.has(iframe)).toBe(false);
    expect(textState.requestId).toBe(6);
    expect(bucket.requestIds.title).toBe(6);
    expect(textState.applied).toBe(false);
    expect(bucket.applied.title).toBe("");

    dom.updateSettings({ ...settings, excludeSelectors: [] });
    expect(node.nodeValue.trim()).toBe("Hu Tao");
    expect(element.getAttribute("title")).toBe("Hu Tao");
  });

  it("combines exclude selectors and memoizes exclusion checks per flush", () => {
    const { dom } = createDom({ excludeSelectors: [".first", ".second"] });
    expect(dom.excludeCombinedSelector).toBe(".first,.second");
    const element = document.createElement("div");
    element.className = "second";
    document.body.appendChild(element);

    dom.excludeMemo = new WeakMap();
    let closestCalls = 0;
    const originalClosest = element.closest.bind(element);
    element.closest = (selector) => {
      closestCalls += 1;
      return originalClosest(selector);
    };
    expect(dom.isExcludedElement(element)).toBe(true);
    expect(dom.isExcludedElement(element)).toBe(true);
    expect(closestCalls).toBe(1);
    expect(dom.excludeMemo.get(element)).toBe(true);
  });

  it("applies :host exclusion inside shadow roots", () => {
    const { dom } = createDom({ excludeSelectors: [] });
    dom.excludeSelectors = [":host"];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const child = document.createElement("span");
    shadow.appendChild(child);
    expect(dom.isExcludedElement(child)).toBe(true);
  });

  it("skips excluded elements before layout and spacing work", () => {
    const { dom } = createDom({ excludeSelectors: [".excluded"] });
    const excluded = document.createElement("div");
    excluded.className = "excluded";
    const textNode = document.createTextNode("胡桃");
    excluded.appendChild(textNode);
    const spacerParent = document.createElement("div");
    spacerParent.className = "excluded";
    spacerParent.append(document.createElement("span"), document.createElement("span"));
    document.body.append(excluded, spacerParent);

    let layoutReads = 0;
    excluded.getBoundingClientRect = () => {
      layoutReads += 1;
      return { top: 0, bottom: 100, left: 0, right: 100, width: 100, height: 100 };
    };
    expect(dom.getPriorityBucket(excluded)).toBe(0);
    expect(layoutReads).toBe(0);

    dom.recordSpacingParent(textNode);
    expect(dom.spacingParents.has(excluded)).toBe(false);
    let injected = 0;
    dom.injectSpaceBetween = () => {
      injected += 1;
    };
    dom.enforceSiblingSpacing(spacerParent);
    expect(injected).toBe(0);
  });

  it("restores overlay parent positioning and caches failed cross-origin iframe probes", () => {
    const { dom } = createDom();
    const parent = document.createElement("div");
    const iframe = document.createElement("iframe");
    iframe.setAttribute("title", "Embedded");
    parent.appendChild(iframe);
    document.body.appendChild(parent);
    let probes = 0;
    Object.defineProperty(iframe, "contentDocument", {
      configurable: true,
      get() {
        probes += 1;
        throw new Error("cross-origin");
      },
    });

    dom.observeIFrame(iframe);
    expect(parent.style.position).toBe("relative");
    expect(dom.iframeOverlays.has(iframe)).toBe(true);
    expect(probes).toBe(1);

    dom.observeIFrame(iframe);
    expect(probes).toBe(1);
    expect(dom.iframeOverlays.size).toBe(1);

    dom.removeIframeOverlay(iframe);
    expect(parent.style.position).toBe("");
    expect(dom.iframeOverlays.has(iframe)).toBe(false);
    expect(dom.iframeOverlayParents.size).toBe(0);
  });

  it("prunes disconnected DOM state maps eagerly and on removals", async () => {
    const { dom } = createDom();
    const element = document.createElement("div");
    const textNode = document.createTextNode("胡桃");
    element.appendChild(textNode);
    const time = document.createElement("time");
    time.textContent = "2024-01-01";
    document.body.append(element, time);
    dom.timestampState.set(time, { original: "2024-01-01", applied: "", strict: true });
    dom.spacingNodes.add(element);
    dom.spacingParents.add(element);
    dom.fitWrapped.add(element);
    element.remove();
    time.remove();
    dom.handleMutations([{ type: "childList", target: document.body, addedNodes: [], removedNodes: [element, time] }]);
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(dom.timestampState.has(time)).toBe(false);
    expect(dom.spacingNodes.has(element)).toBe(false);
    expect(dom.spacingParents.has(element)).toBe(false);
    expect(dom.fitWrapped.has(element)).toBe(false);
  });

  it("skips loose timestamp scans inside excluded elements and shadow roots", () => {
    const { dom } = createDom({ excludeSelectors: [".excluded"] });

    const excluded = document.createElement("div");
    excluded.className = "excluded";
    const excludedLoose = document.createElement("span");
    excludedLoose.textContent = "2024-01-01";
    const excludedContainer = document.createElement("span");
    excludedContainer.className = "video-time";
    excludedContainer.textContent = "2024-01-03";
    excluded.append(excludedLoose, excludedContainer);
    document.body.appendChild(excluded);

    const includedLoose = document.createElement("span");
    includedLoose.textContent = "2024-01-02";
    document.body.appendChild(includedLoose);

    dom.scanTimestamps();
    expect(excludedLoose.textContent).toBe("2024-01-01");
    expect(excludedContainer.textContent).toBe("2024-01-03");
    expect(includedLoose.textContent).not.toBe("2024-01-02");

    const comments = document.createElement("bili-comments");
    comments.className = "excluded";
    document.body.appendChild(comments);
    const shadow = comments.attachShadow({ mode: "open" });
    const shadowLoose = document.createElement("span");
    shadowLoose.textContent = "2024-01-04";
    shadow.appendChild(shadowLoose);

    dom.lastTimestampDiscovery = 0;
    dom.scanTimestamps();
    expect(shadowLoose.textContent).toBe("2024-01-04");

    dom.lastTimestampDiscovery = 0;
    dom.scanShadowRootTimestamps(shadow);
    expect(shadowLoose.textContent).toBe("2024-01-04");
  });
});
