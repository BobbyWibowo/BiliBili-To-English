import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const managerSource = readFileSync(resolve(process.cwd(), "translation/TranslationManager.js"), "utf8");
const managers = [];

function makeSettings() {
  return {
    enabled: true,
    targetLanguage: "en",
    enabledServices: ["google"],
    cache: {
      enabled: true,
      ttlMs: 7 * 24 * 60 * 60 * 1000,
      maxEntries: 2000,
      maxBytes: 4 * 1024 * 1024,
    },
    learn: { properNouns: false, hoyoverseGlossary: false },
    deepl: { apiKey: "", endpointMode: "auto" },
    microsoft: { apiKey: "", region: "", useAzure: false },
    baidu: { appid: "", secret: "" },
    youdao: { appKey: "", appSecret: "" },
    papago: { clientId: "", clientSecret: "" },
  };
}

function createManager() {
  window.BTE = {};
  new Function("window", managerSource)(window);
  const state = { received: [] };

  class FakeGoogle {
    lastError = "google unavailable";
    async translate(texts) {
      state.received.push(texts.slice());
      return texts.map((text) => `Engine:${text}`);
    }
  }

  window.BTE.GoogleEngine = FakeGoogle;
  const settings = makeSettings();
  const manager = new window.BTE.TranslationManager({
    async initialize() {
      return settings;
    },
    onChange() {
      return () => {};
    },
  });
  managers.push(manager);
  return { manager, state };
}

afterEach(() => {
  managers.forEach((manager) => manager.destroy());
  managers.length = 0;
  delete window.languageManager;
});

describe("TranslationManager lexical handler priority", () => {
  it("applies English grammar fixes on long text without unbounded prefix slicing", () => {
    const { manager } = createManager();
    const sentence = "a apple. i am here. ";
    const longText = sentence.repeat(4000).trim();
    const fixed = manager.applyEnglishGrammar(longText, { targetLanguage: "en" });
    expect(fixed.startsWith("an apple. I am here.")).toBe(true);
    expect(fixed.length).toBeGreaterThan(longText.length - 1000);
    expect(manager.applyEnglishGrammar("Dr. smith. a apple.", { targetLanguage: "en" })).toBe(
      "Dr. smith. An apple."
    );
  });

  it("prefers the curated dictionary over Wikidata names in both peekCached and translateMany", async () => {
    const { manager, state } = createManager();
    window.languageManager = {
      getCurrentLanguage: () => "en",
      getTranslation: () => "Dictionary value",
    };
    await manager.initialize();

    let nameCalls = 0;
    manager.officialName = () => {
      nameCalls += 1;
      return "Wikidata value";
    };

    const peek = manager.peekCached("测试文本", { area: "page", targetLanguage: "en" });
    expect(peek).toMatchObject({ translation: "Dictionary value", source: "dict", engine: "dict" });
    expect(nameCalls).toBe(0);

    const translated = await manager.translateMany(["测试文本"], { area: "page", targetLanguage: "en" });
    expect(translated[0]).toMatchObject({
      translation: "Dictionary value",
      source: "dict",
      engine: "dict",
    });
    expect(nameCalls).toBe(0);
    expect(state.received).toEqual([]);
  });

  it("falls through to Wikidata names consistently when the dictionary is skipped", async () => {
    const { manager, state } = createManager();
    window.languageManager = {
      getCurrentLanguage: () => "en",
      getTranslation: () => "Dictionary value",
    };
    await manager.initialize();

    let nameCalls = 0;
    manager.officialName = () => {
      nameCalls += 1;
      return "Wikidata value";
    };

    const peek = manager.peekCached("测试文本", {
      area: "page",
      targetLanguage: "en",
      skipDictionary: true,
    });
    expect(peek).toMatchObject({ translation: "Wikidata value", source: "names", engine: "names" });

    const translated = await manager.translateMany(["测试文本"], {
      area: "page",
      targetLanguage: "en",
      skipDictionary: true,
    });
    expect(translated[0]).toMatchObject({
      translation: "Wikidata value",
      source: "names",
      engine: "names",
    });
    expect(nameCalls).toBe(2);
    expect(state.received).toEqual([]);
  });
});
