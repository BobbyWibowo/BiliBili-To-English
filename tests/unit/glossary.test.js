import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const glossarySource = readFileSync(resolve(process.cwd(), "translation/glossary.js"), "utf8");
const managerSource = readFileSync(resolve(process.cwd(), "translation/TranslationManager.js"), "utf8");
const managers = [];

const fixtureBundle = {
  schema: "bte-glossary",
  schemaVersion: 1,
  id: "fixture-en",
  name: "Fixture EN",
  targetLanguage: "en",
  entries: [
    { source: "原神", target: "Genshin Impact" },
    { source: "神里绫华", target: "Kamisato Ayaka", confidence: 0.97 },
    { source: "荒泷一斗", target: "Arataki Itto", confidence: 0.97 },
    { source: "胡桃", target: "Hu Tao", confidence: 0.35 },
    { source: "火元素", target: "Pyro", confidence: 0.9 },
    { source: "元素反应", target: "Elemental Reaction", confidence: 0.94 },
    { source: "拉娜", target: "Rana", confidence: 0.55 },
    { source: "沙尔·芬德尼尔", target: "Sal Vindagnyr", confidence: 0.88 },
    { source: "超绽放", target: "Hyperbloom", confidence: 0.9 },
    { source: "挪德卡莱", target: "Nod-Krai", confidence: 0.96 },
    { source: "马科修斯", target: "Marchosius", confidence: 0.97 },
  ],
};

function makeSettings({ glossary = true, targetLanguage = "en" } = {}) {
  return {
    enabled: true,
    targetLanguage,
    enabledServices: ["google"],
    cache: {
      enabled: true,
      ttlMs: 7 * 24 * 60 * 60 * 1000,
      maxEntries: 2000,
      maxBytes: 4 * 1024 * 1024,
    },
    learn: { properNouns: false, glossary },
    glossaries: [],
    deepl: { apiKey: "", endpointMode: "auto" },
    microsoft: { apiKey: "", region: "", useAzure: false },
    baidu: { appid: "", secret: "" },
    youdao: { appKey: "", appSecret: "" },
    papago: { clientId: "", clientSecret: "" },
  };
}

function loadModules() {
  window.BTE = {};
  new Function("window", glossarySource)(window);
  new Function("window", managerSource)(window);
}

function createHarness({ glossary = true, targetLanguage = "en", bundling = [fixtureBundle], handler } = {}) {
  loadModules();
  window.BTE.Glossary.configure(bundling);
  const state = { received: [] };
  class FakeGoogle {
    lastError = "google unavailable";
    async translate(texts) {
      state.received.push(texts.slice());
      if (handler) return handler(texts, state);
      return texts.map((text) => `Engine:${text}`);
    }
  }
  window.BTE.GoogleEngine = FakeGoogle;
  const settings = makeSettings({ glossary, targetLanguage });
  const manager = new window.BTE.TranslationManager({
    async initialize() {
      return settings;
    },
    onChange() {
      return () => {};
    },
  });
  managers.push(manager);
  return { manager, state, settings };
}

afterEach(() => {
  managers.forEach((manager) => manager.destroy());
  managers.length = 0;
  delete window.languageManager;
  if (window.BTE) delete window.BTE;
});

describe("universal glossary schema and storage", () => {
  it("validates bundles with defaults, normalization, and limits", () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    const bundle = glossary.validateBundle({
      schema: "bte-glossary",
      schemaVersion: 1,
      name: "  My Glossary  ",
      sourceLanguage: "ignored",
      entries: [
        { source: " 原神 ", target: " Genshin Impact " },
        { source: "拉娜", target: "Rana", confidence: 0.55, group: "npcs" },
        { source: "原神", target: "Genshin Impact" },
      ],
    });
    expect(bundle).toMatchObject({
      schema: "bte-glossary",
      schemaVersion: 1,
      id: "my-glossary",
      name: "My Glossary",
      targetLanguage: "en",
    });
    expect(bundle.entries).toEqual([
      { source: "原神", target: "Genshin Impact", confidence: 1 },
      { source: "拉娜", target: "Rana", confidence: 0.55, group: "npcs" },
    ]);
    expect(() => glossary.validateBundle({ entries: [] })).toThrow();
    expect(() => glossary.validateBundle({ entries: [{ source: "x" }] })).toThrow();
    expect(() => glossary.validateBundle({ targetLanguage: "xx", entries: [{ source: "x", target: "y" }] })).toThrow();
    expect(() => glossary.validateBundle({ entries: [{ source: "x", target: "y", confidence: 0 }] })).toThrow();
    expect(() => glossary.validateBundle({ schemaVersion: 2, entries: [{ source: "x", target: "y" }] })).toThrow();
    expect(() =>
      glossary.validateBundle({
        entries: [
          { source: "x", target: "one" },
          { source: "x", target: "two" },
        ],
      })
    ).toThrow();
  });

  it("loads enabled target-matching glossaries in settings order and reports changes", async () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    const frBundle = { ...fixtureBundle, id: "fixture-fr", name: "Fixture FR", targetLanguage: "fr" };
    const otherBundle = {
      schema: "bte-glossary",
      schemaVersion: 1,
      id: "other-en",
      name: "Other EN",
      entries: [{ source: "重名", target: "Other Name" }],
    };
    const bteBundle = {
      schema: "bte-glossary",
      schemaVersion: 1,
      id: "first-en",
      name: "First EN",
      entries: [{ source: "重名", target: "First Name" }],
    };
    const stored = { "fixture-en": fixtureBundle, "fixture-fr": frBundle, "first-en": bteBundle, "other-en": otherBundle };
    const settings = {
      targetLanguage: "en",
      learn: { glossary: true },
      glossaries: [
        { id: "fixture-en", name: "Fixture EN", targetLanguage: "en", enabled: true },
        { id: "fixture-fr", name: "Fixture FR", targetLanguage: "fr", enabled: true },
        { id: "first-en", name: "First EN", targetLanguage: "en", enabled: true },
        { id: "other-en", name: "Other EN", targetLanguage: "en", enabled: false },
      ],
    };
    expect(await glossary.loadConfigured(settings, stored)).toBe(true);
    expect(glossary.exact("原神")).toBe("Genshin Impact");
    expect(glossary.exact("原神", "fr")).toBeNull();
    expect(glossary.glossaries.map((item) => item.id)).toEqual(["fixture-en", "first-en"]);
    expect(await glossary.loadConfigured(settings, stored)).toBe(false);

    const frSettings = {
      ...settings,
      targetLanguage: "fr-FR",
      glossaries: [{ id: "fixture-fr", name: "Fixture FR", targetLanguage: "fr", enabled: true }],
    };
    expect(await glossary.loadConfigured(frSettings, stored)).toBe(true);
    expect(glossary.exact("原神")).toBeNull();
    expect(glossary.exact("原神", "fr")).toBe("Genshin Impact");
    expect(await glossary.loadConfigured({ ...frSettings, learn: { glossary: false } }, stored)).toBe(true);
    expect(glossary.glossaries).toEqual([]);
    expect(await glossary.loadConfigured({ ...frSettings, learn: { glossary: false } }, stored)).toBe(false);
  });
});

describe("universal glossary matcher", () => {
  it("indexes lazily and resolves exact, envelope, confidence, and target filtering", () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    expect(glossary.indexed).toBe(false);
    glossary.configure([fixtureBundle]);
    expect(glossary.exact(" 胡桃 ")).toBe("Hu Tao");
    expect(glossary.indexed).toBe(true);
    expect(glossary.confidence("胡桃")).toBe(0.35);
    expect(glossary.isInline("胡桃")).toBe(false);
    expect(glossary.isInline("神里绫华")).toBe(true);
    expect(glossary.exactEnvelope("「原神」")).toBe("「Genshin Impact」");
    expect(glossary.exactEnvelope("「神里绫华」。")).toBe("「Kamisato Ayaka」。");
    expect(glossary.exactEnvelope("胡桃，")).toBeNull();
    expect(glossary.exactEnvelope("谢谢胡桃。")).toBeNull();
    expect(glossary.exact("不存在")).toBeNull();
  });

  it("uses leftmost-longest inline matching and protects tokens", () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    glossary.configure([fixtureBundle]);
    expect(glossary.inline("我喜欢玩原神。", "en")).toBe("我喜欢玩 Genshin Impact 。");
    expect(glossary.inline("我喜欢神里绫华和荒泷一斗", "en")).toBe("我喜欢 Kamisato Ayaka 和 Arataki Itto");
    expect(glossary.inline("我喜欢胡桃", "en")).toBe("我喜欢胡桃");
    expect(glossary.inline("神里绫华", "fr")).toBe("神里绫华");
    const protectedText = glossary.inlineProtected("我喜欢原神", "en");
    expect(protectedText).toMatch(/BTG[A-Z]{8}/);
    const tokens = protectedText.match(/BTG[A-Z]{8}/g);
    expect(glossary.restore(protectedText)).toBe("我喜欢 Genshin Impact");
    expect(glossary.missingTokens("我喜欢" + tokens[0], "I like nothing")).toBe(true);
    expect(glossary.missingTokens("我喜欢" + tokens[0], "I like " + tokens[0].toLowerCase())).toBe(false);
    expect(glossary.stripProtectedTokens("A " + tokens[0] + " B")).toBe("A   B");
  });

  it("resolves duplicate terms by glossary order and keeps first ownership across confidence levels", () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    const first = {
      schema: "bte-glossary",
      schemaVersion: 1,
      id: "first",
      name: "First",
      entries: [{ source: "重名", target: "First Name", confidence: 0.4 }],
    };
    const second = {
      schema: "bte-glossary",
      schemaVersion: 1,
      id: "second",
      name: "Second",
      entries: [{ source: "重名", target: "Second Name", confidence: 0.99 }],
    };
    glossary.configure([first, second]);
    expect(glossary.exact("重名")).toBe("First Name");
    expect(glossary.inline("这是重名测试", "en")).toBe("这是重名测试");
    glossary.configure([second, first]);
    expect(glossary.exact("重名")).toBe("Second Name");
    expect(glossary.inline("这是重名测试", "en")).toBe("这是 Second Name 测试");
  });

  it("handles NFC compatibility forms and unchanged UTF-8 text", () => {
    loadModules();
    const glossary = window.BTE.Glossary;
    glossary.configure([fixtureBundle]);
    expect(glossary.exact("神里绫华")).toBe("Kamisato Ayaka");
    expect(glossary.exact("（原神）")).toBeNull();
    expect(glossary.inline("神里绫华", "en")).toBe("Kamisato Ayaka");
  });
});

describe("universal glossary translation integration", () => {
  it("returns exact names only when enabled and target matches", async () => {
    const { manager, state } = createHarness();
    const first = await manager.translateMany(["胡桃"], { area: "page" });
    expect(first[0]).toMatchObject({ translation: "Hu Tao", engine: "glossary", fromCache: false });
    expect(state.received).toEqual([]);
    expect(manager.peekCached("胡桃", { area: "page" }).translation).toBe("Hu Tao");

    const otherTarget = await manager.translateMany(["胡桃"], { area: "page", targetLanguage: "fr" });
    expect(otherTarget[0].engine).toBe("google");
    expect(state.received).toEqual([["胡桃"]]);

    const disabled = createHarness({ glossary: false });
    const offResult = await disabled.manager.translateMany(["胡桃"], { area: "page" });
    expect(offResult[0].engine).toBe("google");
    expect(disabled.state.received).toEqual([["胡桃"]]);
  });

  it("protects high-confidence inline terms and leaves low-confidence names to the engine", async () => {
    const { manager, state } = createHarness({
      handler: (texts) => texts.map(() => "Translated"),
    });
    const mixed = await manager.translateMany(["我喜欢神里绫华和荒泷一斗"], { area: "page" });
    expect(mixed[0].translation).toBe("Translated");
    expect(state.received[0][0]).not.toContain("神里绫华");
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/i);
    expect(window.BTE.Glossary.restore(state.received[0][0])).toBe("我喜欢 Kamisato Ayaka 和 Arataki Itto");

    const ambiguous = await manager.translateMany(["我喜欢胡桃"], { area: "page" });
    expect(ambiguous[0].translation).toBe("Translated");
    expect(state.received.at(-1)).toEqual(["我喜欢胡桃"]);
  });

  it("protects canonical inline terms from casing and retries when tokens are dropped", async () => {
    const first = createHarness({
      handler: (texts) => texts.map((text) => text.replace("我喜欢", "I like").toLowerCase()),
    });
    const out = await first.manager.translateMany(["我喜欢原神"], { area: "page" });
    expect(first.state.received[0][0]).not.toContain("Genshin Impact");
    expect(out[0].translation).toBe("I like Genshin Impact");

    const retry = createHarness({
      handler: (texts) =>
        texts[0].includes("BTG")
          ? texts.map(() => "Token lost")
          : texts.map((text) => text.replace("我喜欢", "I like")),
    });
    const retried = await retry.manager.translateMany(["我喜欢神里绫华"], { area: "page" });
    expect(retried[0].translation).toBe("I like Kamisato Ayaka");
    expect(retry.state.received).toHaveLength(2);
    expect(retry.state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(retry.state.received[1][0]).toBe("我喜欢 Kamisato Ayaka");
  });

  it("resolves article grammar and completed inline lines without calling the engine", async () => {
    const article = createHarness({
      handler: (texts) => texts.map((text) => text.replace("我释放", "I cast a")),
    });
    const out = await article.manager.translateMany(["我释放元素反应"], { area: "page" });
    expect(out[0].translation).toBe("I cast an Elemental Reaction");

    const combined = createHarness();
    const complete = await combined.manager.translateMany(["神里绫华荒泷一斗"], { area: "page" });
    expect(complete[0]).toMatchObject({
      translation: "Kamisato Ayaka Arataki Itto",
      engine: "glossary",
      fromCache: false,
    });
    const punctuated = await combined.manager.translateMany(["神里绫华、荒泷一斗"], { area: "page" });
    expect(punctuated[0].translation).toBe("Kamisato Ayaka, Arataki Itto");
    expect(combined.state.received).toEqual([]);
  });

  it("handles conservative outer-punctuation envelopes without engines", async () => {
    const { manager, state } = createHarness();
    await manager.initialize();
    const partials = [];
    const inputs = [
      "胡桃。",
      "「原神」",
      "『胡桃』",
      "《火元素》",
      "（沙尔·芬德尼尔）",
      "(胡桃)",
      "「胡桃！？」",
      "「胡桃」。",
      "胡桃，",
      "谢谢胡桃。",
    ];
    const out = await manager.translateMany(inputs, {
      area: "page",
      targetLanguage: "en",
      onPartial: (event) => partials.push(event),
    });
    expect(out[0]).toMatchObject({ translation: "Hu Tao.", engine: "glossary", source: "glossary" });
    expect(out[1].translation).toBe("\"Genshin Impact\"");
    expect(out[2].translation).toBe("'Hu Tao'");
    expect(out[3].translation).toBe("\"Pyro\"");
    expect(out[4].translation).toBe("(Sal Vindagnyr)");
    expect(out[5].translation).toBe("(Hu Tao)");
    expect(out[6].translation).toBe("\"Hu Tao!?\"");
    expect(out[7].translation).toBe("\"Hu Tao\".");
    expect(out[8].engine).toBe("google");
    expect(out[9].engine).toBe("google");
    expect(partials.filter((event) => event.engine === "glossary")).toHaveLength(8);
    expect(state.received).toEqual([["胡桃，", "谢谢胡桃。"]]);
  });

  it("keeps preprocessing order: counts, glossary inline, slang, then spacing", async () => {
    const { manager, state } = createHarness({
      handler: (texts) => texts.map((text) => text.replace("我喜欢", "I like")),
    });
    await manager.initialize();
    const slangCalls = [];
    window.BTE.Slang = {
      line: () => null,
      inline(text) {
        slangCalls.push(text);
        return String(text || "")
          .split("神里")
          .join(" SLANG ")
          .split("10k")
          .join("TEN-K");
      },
    };
    const prepared = manager.preprocessInputText("1万神里绫华", "en");
    expect(prepared).toContain("TEN-K");
    expect(prepared).toMatch(/BTG[A-Z]{8}/);
    expect(prepared).not.toContain("SLANG");
    expect(prepared).not.toContain("神里");
    expect(slangCalls[0]).toContain("10k");
    expect(slangCalls[0]).toMatch(/BTG[A-Z]{8}/);
    expect(window.BTE.Glossary.restore(prepared)).toBe("TEN-K Kamisato Ayaka");

    const spaced = manager.preprocessInputText("  神里绫华2024  ", "en");
    expect(window.BTE.Glossary.restore(spaced)).toBe("Kamisato Ayaka 2024");

    const translated = await manager.translateMany(["我喜欢神里绫华"], { area: "page" });
    expect(state.received[0][0]).not.toContain("SLANG");
    expect(state.received[0][0]).not.toContain("神里绫华");
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(translated[0].translation).toBe("I like Kamisato Ayaka");
  });

  it("clears session, hot, known-output, and backoff caches when glossaries change", () => {
    const { manager } = createHarness();
    manager.sessionCache.set("k", { value: "v", at: Date.now(), bytes: 1 });
    manager.memoryCache.set("k", "v");
    manager.knownOutputs.set("en", { set: new Set(["x"]), queue: ["x"] });
    manager.failureBackoff.set("k", Date.now());
    manager.invalidateGlossaryCaches();
    expect(manager.sessionCache.size).toBe(0);
    expect(manager.sessionBytes).toBe(0);
    expect(manager.memoryCache.get("k")).toBeUndefined();
    expect(manager.knownOutputs.size).toBe(0);
    expect(manager.failureBackoff.size).toBe(0);
  });
});
