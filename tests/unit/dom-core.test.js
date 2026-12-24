import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDom({ bilingual = "off", hover = false, translate = null } = {}) {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: bilingual, comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { hoyoverseGlossary: false, fitText: false, hoverTranslate: hover },
  };
  const translationManager = {
    peekCached: (source) => ({
      translation: translate ? translate(source) : `EN:${source}`,
      fromCache: false,
    }),
    translateMany: async () => [],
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
  dom.detectArea = () => "page";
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

describe("DomTranslator core translation behavior", () => {
  it("translates text nodes in-place for the off mode", () => {
    const element = document.createElement("div");
    const node = document.createTextNode("胡桃");
    element.appendChild(node);
    document.body.appendChild(element);
    const { dom } = createDom({ translate: () => "Hu Tao" });
    dom.processTextNode(node);
    expect(node.nodeValue).toBe("Hu Tao");
    expect(dom.textState.get(node)).toMatchObject({ applied: true, original: "胡桃" });
  });

  it("renders stacked and side-by-side bilingual text with owned spans", () => {
    const stackedParent = document.createElement("div");
    const stackedNode = document.createTextNode("胡桃");
    stackedParent.appendChild(stackedNode);
    document.body.appendChild(stackedParent);
    const stacked = createDom({ bilingual: "stacked", translate: () => "Hu Tao" });
    stacked.dom.processTextNode(stackedNode);
    expect(stackedNode.nodeValue).toBe("胡桃");
    const stackedExtra = stackedParent.querySelector(".bte-bilingual.bte-stacked");
    expect(stackedExtra).toBeTruthy();
    expect(stackedExtra.getAttribute("data-bte-owned")).toBe("1");
    expect(stackedExtra.textContent).toBe("Hu Tao");

    const sideParent = document.createElement("div");
    const sideNode = document.createTextNode("胡桃");
    sideParent.appendChild(sideNode);
    document.body.appendChild(sideParent);
    const side = createDom({ bilingual: "sideBySide", translate: () => "Hu Tao" });
    side.dom.processTextNode(sideNode);
    expect(sideParent.querySelector(".bte-bilingual.bte-sideBySide").textContent).toBe(" | Hu Tao");
  });

  it("translates title, alt, placeholder, and aria-label attributes", () => {
    const image = document.createElement("img");
    image.setAttribute("alt", "胡桃");
    image.setAttribute("title", "原神");
    const input = document.createElement("input");
    input.setAttribute("placeholder", "胡桃");
    input.setAttribute("aria-label", "原神");
    document.body.append(image, input);
    const { dom } = createDom({ translate: (source) => (source === "胡桃" ? "Hu Tao" : "Genshin Impact") });
    dom.processAttributes(image);
    dom.processAttributes(input);
    expect(image.getAttribute("alt")).toBe("Hu Tao");
    expect(image.getAttribute("title")).toBe("Genshin Impact");
    expect(input.getAttribute("placeholder")).toBe("Hu Tao");
    expect(input.getAttribute("aria-label")).toBe("Genshin Impact");
  });

  it("shows the original text in the hover tip for translated elements", () => {
    const element = document.createElement("div");
    const node = document.createTextNode("胡桃");
    element.appendChild(node);
    document.body.appendChild(element);
    const { dom } = createDom({ hover: true, translate: () => "Hu Tao" });
    dom.processTextNode(node);
    expect(node.nodeValue).toBe("Hu Tao");
    dom.handleHover({ composedPath: () => [element], target: element });
    expect(dom.hoverTip.textContent).toBe("胡桃");
    expect(dom.hoverTip.style.display).toBe("block");
    dom.hideHoverTip();
    expect(dom.hoverTip.style.display).toBe("none");
  });

  it("localizes relative and absolute timestamps", () => {
    const { dom } = createDom();
    const time = document.createElement("time");
    time.textContent = "2024-01-01";
    document.body.appendChild(time);
    dom.processTimestampElement(time, false);
    expect(time.textContent).toBe("Jan 1, 2024");
    expect(dom.localizeRelativeTime("昨天")).toBe("yesterday");
    expect(dom.localizeRelativeTime("3分钟前")).toBe("3 minutes ago");
    expect(dom.formatRelativeTime("10.5", true)).toBeNull();
  });
});
