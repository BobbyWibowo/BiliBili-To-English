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
  const manager = new window.BTE.CaptionManager(
    {
      peekCached: () => ({ translation: null, fromCache: false }),
      translateMany: async () => [],
      normalizeText: (text) => String(text || "").trim(),
      preprocessInputText: (text) => String(text || ""),
    },
    {
      async initialize() {
        return settings;
      },
      onChange() {
        return () => {};
      },
    }
  );
  manager.settings = settings;
  manager.running = true;
  return manager;
}

afterEach(() => {
  delete globalThis.fetch;
  delete window.BTE;
});

describe("CaptionManager URL policy", () => {
  it("rejects forged bridge URLs and accepts strict CDN URLs", () => {
    const manager = createManager();
    manager.handleBridgeMessage({
      source: window,
      data: {
        __bteBridge: true,
        kind: "tracks",
        data: {
          tracks: [
            { url: "https://attacker.example/?x=.hdslb.com", lan: "zh-CN" },
            { url: "https://user:pass@aisubtitle.hdslb.com/a.json", lan: "zh-CN" },
            { url: "http://aisubtitle.hdslb.com/legacy.json", lan: "zh-CN" },
            { url: "https://aisubtitle.hdslb.com/good.json", lan: "zh-CN" },
          ],
        },
      },
    });
    expect(Array.from(manager.bridgeTracks.keys())).toEqual([
      "https://aisubtitle.hdslb.com/legacy.json",
      "https://aisubtitle.hdslb.com/good.json",
    ]);
  });

  it("never fetches disallowed subtitle URLs and omits credentials for CDN fetches", async () => {
    const manager = createManager();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: () => "application/json" },
      text: async () => JSON.stringify({ body: [{ from: 0, to: 1, content: "你好" }] }),
    }));
    globalThis.fetch = fetchMock;

    expect(await manager.fetchSubtitleBody("https://attacker.example/subtitle.json")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const body = await manager.fetchSubtitleBody("https://aisubtitle.hdslb.com/good.json");
    expect(body).toEqual([{ from: 0, to: 1, content: "你好" }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://aisubtitle.hdslb.com/good.json");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "omit" });
  });
});
