import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const domSource = readFileSync(resolve(process.cwd(), "dom/DomTranslator.js"), "utf8");

function createDom() {
  window.BTE = {};
  new Function("window", domSource)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    areas: { page: true, comments: true, dynamic: true, danmaku: true, captions: true, creatorPages: true },
    bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
    learn: { hoyoverseGlossary: false, fitText: false },
  };
  const translationManager = {
    peekCached: () => ({ translation: null, fromCache: false }),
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
  return { dom, settings };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("Dynamic in-place comment observation", () => {
  it("classifies .bili-dyn-comment and text inside comment shadow roots as comments", () => {
    const { dom } = createDom();
    const panel = document.createElement("div");
    panel.className = "bili-dyn-comment";
    const label = document.createElement("span");
    label.textContent = "评论";
    panel.appendChild(label);
    document.body.appendChild(panel);
    expect(dom.detectArea(label)).toBe("comments");

    const host = document.createElement("bili-comments");
    panel.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const wrap = document.createElement("div");
    const text = document.createElement("span");
    text.textContent = "评论正文";
    wrap.appendChild(text);
    root.appendChild(wrap);
    expect(dom.detectArea(text)).toBe("comments");
  });

  it("observes comment shadow roots attached after the host is inserted", () => {
    vi.useFakeTimers();
    const { dom } = createDom();
    dom.queueNode = () => {};
    dom.scanTimestamps = () => {};

    const panel = document.createElement("div");
    panel.className = "bili-dyn-comment";
    const host = document.createElement("bili-comments");
    panel.appendChild(host);
    document.body.appendChild(panel);

    dom.startCommentsPoll();
    vi.advanceTimersByTime(250);
    expect(host.shadowRoot).toBeNull();

    const root = host.attachShadow({ mode: "open" });
    const thread = document.createElement("bili-comment-thread-renderer");
    root.appendChild(thread);
    vi.advanceTimersByTime(250);
    expect(dom.observedRoots.has(root)).toBe(true);
    expect(thread.shadowRoot).toBeNull();

    const threadRoot = thread.attachShadow({ mode: "open" });
    const reply = document.createElement("bili-comment-reply-renderer");
    threadRoot.appendChild(reply);
    vi.advanceTimersByTime(250);
    expect(dom.observedRoots.has(threadRoot)).toBe(true);
    expect(reply.shadowRoot).toBeNull();

    const replyRoot = reply.attachShadow({ mode: "open" });
    vi.advanceTimersByTime(250);
    expect(dom.observedRoots.has(replyRoot)).toBe(true);
    dom.stop();
  });
});
