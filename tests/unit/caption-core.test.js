import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve(process.cwd(), "captions/CaptionManager.js"), "utf8");

function createManager() {
  window.BTE = {};
  new Function("window", source)(window);
  const settings = {
    enabled: true,
    targetLanguage: "en",
    engine: "google",
    areas: { captions: true },
    learn: { hoyoverseGlossary: false },
    bilingual: { captions: "off" },
  };
  const translationManager = {
    peekCached: () => ({ translation: null, fromCache: false }),
    translateMany: async (texts) => texts.map((text) => ({ translation: `EN:${text}` })),
    normalizeText: (text) => String(text || "").trim(),
    preprocessInputText: (text) => String(text || ""),
  };
  const manager = new window.BTE.CaptionManager(translationManager, {
    async initialize() {
      return settings;
    },
    onChange() {
      return () => {};
    },
  });
  manager.settings = settings;
  manager.running = true;
  return { manager, settings };
}

afterEach(() => {
  document.body.innerHTML = "";
  delete window.BTE;
});

describe("CaptionManager core parsing and timing", () => {
  it("parses, normalizes, deduplicates, and ranks subtitle tracks", () => {
    const { manager } = createManager();
    const tracks = manager.parseSubtitleTracks({
      data: {
        subtitle: {
          subtitles: [
            { lan: "ai-zh", lan_doc: "中文（自动生成）", subtitle_url: "//aisubtitle.hdslb.com/a.json" },
            { lan: "en", lan_doc: "English", subtitle_url: "https://aisubtitle.hdslb.com/a.json" },
            { lan: "zh-CN", lan_doc: "中文", subtitle_url: "http://i0.hdslb.com/b.json" },
          ],
        },
      },
    });
    expect(tracks).toEqual([
      {
        lan: "ai-zh",
        lanDoc: "中文（自动生成）",
        subtitleUrl: "https://aisubtitle.hdslb.com/a.json",
      },
      {
        lan: "zh-CN",
        lanDoc: "中文",
        subtitleUrl: "https://i0.hdslb.com/b.json",
      },
    ]);
    const ranked = manager.rankSubtitleTracks([
      { lan: "en", lanDoc: "English", subtitleUrl: "https://example.test/en.json" },
      { lan: "ai-zh", lanDoc: "中文", subtitleUrl: "https://example.test/zh.json" },
    ]);
    expect(ranked[0].lan).toBe("ai-zh");

    const fromString = manager.parseSubtitleTracks(
      '{"subtitle_url":"//aisubtitle.hdslb.com/string.json","lan":"zh-CN"}'
    );
    expect(fromString).toEqual([
      {
        lan: "",
        lanDoc: "",
        subtitleUrl: "https://aisubtitle.hdslb.com/string.json",
      },
    ]);
  });

  it("parses subtitle bodies, builds sentence groups, and resolves units/timing", () => {
    const { manager } = createManager();
    const body = manager.parseSubtitlePayload({
      data: {
        body: [
          { from: "1.5", to: "3", content: " 你好 " },
          { from: 4, to: 5, content: "   " },
        ],
      },
    });
    expect(body).toEqual([{ from: 1.5, to: 3, content: "你好" }]);

    const timed = manager.buildTimedEntries(
      [
        { from: 0, to: 2, content: "你好" },
        { from: 2.5, to: 4, content: "世界" },
        { from: 20, to: 21, content: "再见" },
      ],
      new Map([["你好", "Hello"]])
    );
    expect(timed[0]).toMatchObject({ original: "你好", translated: "Hello" });
    const { groups, groupOf } = manager.buildSentenceGroups(timed);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ text: "你好世界", lines: ["你好", "世界"] });
    expect(groupOf.get("世界")).toBe(groups[0]);
    expect(manager.resolveSentenceUnits({ groupOf }, ["你好", "世界", "再见"])).toEqual([
      { text: "你好世界", lines: ["你好", "世界"] },
      { text: "再见", lines: ["再见"] },
    ]);
    expect(manager.findTimedIndexAt(timed, 0)).toBe(0);
    expect(manager.findTimedIndexAt(timed, 2.5)).toBe(1);
    expect(manager.findTimedIndexAt(timed, 3)).toBe(1);
    expect(manager.findTimedIndexAt(timed, 20)).toBe(2);
  });

  it("clears the hedge timer when the main branch rejects", async () => {
    vi.useFakeTimers();
    try {
      const { manager } = createManager();
      manager.urgentPriority = () => 0;
      manager.hedgeEngineName = () => "microsoft";
      manager.hedgeDelayMs = () => 10;
      const calls = [];
      manager.translateCaptionUnits = vi.fn((...args) => {
        calls.push(args);
        return Promise.reject(new Error("main failed"));
      });
      await expect(
        manager.withHedge("key", { map: new Map() }, ["你好"], 0)
      ).rejects.toThrow("main failed");
      await vi.advanceTimersByTimeAsync(50);
      expect(calls).toHaveLength(1);
      expect(manager.hedgesSent || 0).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops caption prefetch when the cache epoch changes during initial awaits", async () => {
    const { manager } = createManager();
    manager.isVideoRoute = () => true;
    manager.extractVideoContext = () => ({ bvid: "BV1", aid: null, cid: null });
    manager.loadStoredSubtitleBody = async () => {
      manager.cacheEpoch += 1;
      return null;
    };
    let ensureCalls = 0;
    manager.ensureContextCid = async () => {
      ensureCalls += 1;
      return { bvid: "BV1", cid: "1" };
    };
    await manager.prefetchCurrentVideo(false);
    expect(ensureCalls).toBe(0);
    expect(manager.prefetchInFlight.size).toBe(0);
  });

  it("applies translated subtitle map entries to caption elements", () => {
    const { manager } = createManager();
    manager.currentVideoCacheKey = "key";
    manager.currentSubtitleData = {
      context: null,
      map: new Map([["你好", "Hello"]]),
      timed: [{ from: 0, to: 5, original: "你好", translated: "Hello" }],
      createdAt: Date.now(),
    };
    const element = document.createElement("div");
    element.textContent = "你好";
    document.body.appendChild(element);
    manager.applyToCaptionElement(element);
    expect(element.textContent).toBe("Hello");
    expect(manager.originalFor(element)).toBe("你好");
  });
});
