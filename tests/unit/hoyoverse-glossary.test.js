import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const glossarySource = readFileSync(resolve(process.cwd(), "translation/hoyoverseGlossary.js"), "utf8");
const glossaryDataSources = {
  genshin: readFileSync(resolve(process.cwd(), "translation/glossaries/genshin.js"), "utf8"),
  honkaiStarRail: readFileSync(
    resolve(process.cwd(), "translation/glossaries/honkai-star-rail.js"),
    "utf8"
  ),
  zenlessZoneZero: readFileSync(
    resolve(process.cwd(), "translation/glossaries/zenless-zone-zero.js"),
    "utf8"
  ),
  petitPlanet: readFileSync(resolve(process.cwd(), "translation/glossaries/petit-planet.js"), "utf8"),
};
const slangSource = readFileSync(resolve(process.cwd(), "translation/slang.js"), "utf8");
const managerSource = readFileSync(resolve(process.cwd(), "translation/TranslationManager.js"), "utf8");
const managers = [];

function makeSettings({ glossary = false, targetLanguage = "en" } = {}) {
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
    learn: { properNouns: false, hoyoverseGlossary: glossary },
    deepl: { apiKey: "", endpointMode: "auto" },
    microsoft: { apiKey: "", region: "", useAzure: false },
    baidu: { appid: "", secret: "" },
    youdao: { appKey: "", appSecret: "" },
    papago: { clientId: "", clientSecret: "" },
  };
}

function loadModules() {
  window.BTE = {};
  for (const dataSource of Object.values(glossaryDataSources)) {
    new Function("window", dataSource)(window);
  }
  new Function("window", glossarySource)(window);
  new Function("window", managerSource)(window);
}

function createHarness({ glossary = true, targetLanguage = "en", handler } = {}) {
  loadModules();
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
  if (window.BTE) delete window.BTE.Slang;
});

describe("HoYoverse glossary data", () => {
  const gameKbs = {
    genshin: {
      kb: ".kilo/knowledge/genshin-glossary.json",
      source: "translation/glossaries/genshin.js",
      marker: "// @bte-glossary-kb genshin-glossary",
    },
    honkaiStarRail: {
      kb: ".kilo/knowledge/honkai-star-rail-glossary.json",
      source: "translation/glossaries/honkai-star-rail.js",
      marker: "// @bte-glossary-kb honkai-star-rail-glossary",
    },
    zenlessZoneZero: {
      kb: ".kilo/knowledge/zenless-zone-zero-glossary.json",
      source: "translation/glossaries/zenless-zone-zero.js",
      marker: "// @bte-glossary-kb zenless-zone-zero-glossary",
    },
    petitPlanet: {
      kb: ".kilo/knowledge/petit-planet-glossary.json",
      source: "translation/glossaries/petit-planet.js",
      marker: "// @bte-glossary-kb petit-planet-glossary",
    },
  };

  it("builds matcher indexes lazily", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    expect(glossary.indexed).toBe(false);
    expect(glossary.games.genshin.groups.characters.length).toBeGreaterThan(0);
    expect(glossary.exact("原神")).toBe("Genshin Impact");
    expect(glossary.indexed).toBe(true);
  });

  it("contains per-game grouped, alphabetically sorted terms with confidence and optional local KBs", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    expect(glossary.gameOrder).toEqual(Object.keys(gameKbs));
    expect(glossary.games.genshin.title).toBe("Genshin Impact");
    expect(glossary.games.genshin.gameVersion).toBe("7.3");
    expect(glossary.games.honkaiStarRail.title).toBe("Honkai: Star Rail");
    expect(glossary.games.honkaiStarRail.gameVersion).toBe("4.8");
    expect(glossary.games.zenlessZoneZero.title).toBe("Zenless Zone Zero");
    expect(glossary.games.petitPlanet.title).toBe("Petit Planet");
    expect(Object.keys(glossary.games.genshin.groups)).toEqual([
      "characters",
      "nameParts",
      "elements",
      "reactions",
      "nations",
      "npcs",
      "generic",
    ]);
    expect(glossary.games.genshin.groups.characters).toHaveLength(127);
    expect(glossary.games.genshin.groups.nameParts).toHaveLength(27);
    expect(glossary.games.genshin.groups.elements).toHaveLength(15);
    expect(glossary.games.genshin.groups.reactions).toHaveLength(27);
    expect(glossary.games.genshin.groups.nations).toHaveLength(99);
    expect(glossary.games.genshin.groups.npcs).toHaveLength(115);
    expect(glossary.games.genshin.groups.generic).toHaveLength(21);
    expect(Object.keys(glossary.games.honkaiStarRail.groups)).toEqual([
      "characters",
      "nameParts",
      "nations",
      "npcs",
      "generic",
    ]);
    expect(glossary.games.honkaiStarRail.groups.characters).toHaveLength(88);
    expect(glossary.games.honkaiStarRail.groups.nameParts).toHaveLength(2);
    expect(glossary.games.honkaiStarRail.groups.nations).toHaveLength(102);
    expect(glossary.games.honkaiStarRail.groups.npcs).toHaveLength(91);
    expect(glossary.games.honkaiStarRail.groups.generic).toHaveLength(21);
    expect(Object.keys(glossary.games.zenlessZoneZero.groups)).toEqual([
      "characters",
      "nameParts",
      "nations",
      "npcs",
      "generic",
    ]);
    expect(glossary.games.zenlessZoneZero.groups.characters).toHaveLength(65);
    expect(glossary.games.zenlessZoneZero.groups.nameParts).toHaveLength(6);
    expect(glossary.games.zenlessZoneZero.groups.nations).toHaveLength(42);
    expect(glossary.games.zenlessZoneZero.groups.npcs).toHaveLength(44);
    expect(glossary.games.zenlessZoneZero.groups.generic).toHaveLength(16);
    expect(glossary.games.petitPlanet.groups.characters).toHaveLength(10);
    expect(glossary.games.petitPlanet.groups.npcs).toHaveLength(6);
    expect(glossary.games.petitPlanet.groups.generic).toHaveLength(23);
    expect(glossary.entries).toHaveLength(947);

    const owners = new Map();
    for (const [gameId, info] of Object.entries(gameKbs)) {
      const game = glossary.games[gameId];
      expect(game).not.toHaveProperty("kb");
      const kbPath = resolve(process.cwd(), info.kb);
      const kb = existsSync(kbPath) ? JSON.parse(readFileSync(kbPath, "utf8")) : null;
      const sourceText = readFileSync(resolve(process.cwd(), info.source), "utf8");
      expect(sourceText.split(/\r?\n/)).toContain(info.marker);
      if (kb) {
        expect(kb.game_title).toBe(game.title);
        expect(kb.glossary_source).toBe(info.source);
        expect(kb.kb_marker).toBe(info.marker);
        expect(kb.inline_confidence).toBe(glossary.inlineConfidence);
        expect(kb.game_version).toBe(game.gameVersion);
        expect(kb.group_order).toEqual(Object.keys(game.groups));
        const gameRows = Object.values(game.groups).reduce((sum, rows) => sum + rows.length, 0);
        expect(kb.term_count).toBe(gameRows);
      }
      const gameSeen = new Set();
      for (const [group, rows] of Object.entries(game.groups)) {
        const sorted = rows.slice().sort((a, b) => {
          const byEn = a[1].toLowerCase().localeCompare(b[1].toLowerCase());
          return byEn !== 0 ? byEn : a[0].localeCompare(b[0], "zh");
        });
        expect(rows).toEqual(sorted);
        if (kb) expect(kb.groups[group].terms).toHaveLength(rows.length);
        rows.forEach(([zh, en, confidence], index) => {
          expect(gameSeen.has(zh)).toBe(false);
          gameSeen.add(zh);
          if (!owners.has(zh)) owners.set(zh, { en, confidence, gameId });
          const owner = owners.get(zh);
          expect(en).toMatch(/\S/);
          expect(confidence).toBeGreaterThan(0);
          expect(confidence).toBeLessThanOrEqual(1);
          expect(glossary.exact(zh)).toBe(owner.en);
          expect(glossary.confidence(zh)).toBe(owner.confidence);
          expect(
            glossary.entries.some(
              (entry) => entry[0] === zh && entry[3] === group && entry[4] === gameId
            )
          ).toBe(true);
          if (kb) {
            expect(kb.groups[group].terms[index]).toMatchObject({
              zh,
              en,
              confidence,
              inline: confidence >= glossary.inlineConfidence,
            });
          }
        });
      }
    }

    expect(glossary.exact("胡桃")).toBe("Hu Tao");
    expect(glossary.exact(" 神里绫华 ")).toBe("Kamisato Ayaka");
    expect(glossary.exact("荒泷一斗")).toBe("Arataki Itto");
    expect(glossary.exact("雷电将军")).toBe("Raiden Shogun");
    expect(glossary.exact("魈")).toBe("Xiao");
    expect(glossary.exact("奇偶·男性")).toBe("Manekin");
    expect(glossary.exact("神里")).toBe("Kamisato");
    expect(glossary.exact("绫华")).toBe("Ayaka");
    expect(glossary.exact("绫人")).toBe("Ayato");
    expect(glossary.exact("胡")).toBe("Hu");
    expect(glossary.exact("桃")).toBe("Tao");
    expect(glossary.exact("鹿野院")).toBe("Shikanoin");
    expect(glossary.exact("梦见月")).toBe("Yumemizuki");
    expect(glossary.exact("将军")).toBe("Shogun");
    expect(glossary.exact("火元素")).toBe("Pyro");
    expect(glossary.exact("水")).toBe("Hydro");
    expect(glossary.exact("超绽放")).toBe("Hyperbloom");
    expect(glossary.exact("月感电")).toBe("Lunar-Charged");
    expect(glossary.exact("星超导")).toBe("Stellar-Conduct");
    expect(glossary.exact("星扩散")).toBe("Stellar Swirl");
    expect(glossary.exact("挪德卡莱")).toBe("Nod-Krai");
    expect(glossary.exact("沙尔·芬德尼尔")).toBe("Sal Vindagnyr");
    expect(glossary.exact("芬德尼尔")).toBe("Sal Vindagnyr");
    expect(glossary.exact("琅玕")).toBe("Lang-Gan");
    expect(glossary.exact("亥珀波瑞亚")).toBe("Hyperborea");
    expect(glossary.exact("马科修斯")).toBe("Marchosius");
    expect(glossary.exact("席诺拉")).toBe("La Signora");
    expect(glossary.exact("菅名卡帕奇莉")).toBe("Kanna Kapatcir");
    expect(glossary.exact("温妮莎")).toBe("Vennessa");
    expect(glossary.exact("蒂莱尔")).toBe("Direidyth");
    expect(glossary.exact("拉娜")).toBe("Rana");
    expect(glossary.exact("婕德")).toBe("Jeht");
    expect(glossary.exact("阿佩普")).toBe("Apep");
    expect(glossary.exact("卡利贝尔")).toBe("Caribert");
    expect(glossary.exact("铜雀")).toBe("Pervases");
    expect(glossary.exact("移霄导天真君")).toBe("Skybracer");
    expect(glossary.exact("娜布·玛莉卡塔")).toBe("Nabu Malikata");
    expect(glossary.exact("原石")).toBe("Primogem");
    expect(glossary.exact("原粹树脂")).toBe("Original Resin");
    expect(glossary.exact("纠缠之缘")).toBe("Intertwined Fate");
    expect(glossary.exact("星琼")).toBe("Stellar Jade");
    expect(glossary.exact("星轨专票")).toBe("Star Rail Special Pass");
    expect(glossary.exact("后备开拓力")).toBe("Reserve Trailblaze Power");
    expect(glossary.exact("菲林")).toBe("Polychrome");
    expect(glossary.exact("电量")).toBe("Battery Charge");
    expect(glossary.exact("储蓄电量")).toBe("Backup Battery Charge");
    expect(glossary.exact("露芽")).toBe("Lucasprouts");
    expect(glossary.exact("星果")).toBe("Starberry");
    expect(glossary.exact("奇物海哨")).toBe("Curio Sea Whistle");
    expect(glossary.exact("原神")).toBe("Genshin Impact");
    expect(glossary.exact("龙脊雪山")).toBe("Dragonspine");
    expect(glossary.exact("层岩巨渊")).toBe("The Chasm");
    expect(glossary.exact("金苹果群岛")).toBe("Golden Apple Archipelago");
    expect(glossary.exact("雾海群岛")).toBe("Haar Islands");
    expect(glossary.exact("崩坏：星穹铁道")).toBe("Honkai: Star Rail");
    expect(glossary.exact("崩坏星穹铁道")).toBe("Honkai: Star Rail");
    expect(glossary.exact("崩坏:星穹铁道")).toBe("Honkai: Star Rail");
    expect(glossary.inline("我喜欢崩坏星穹铁道。", "en")).toBe("我喜欢 Honkai: Star Rail 。");
    expect(glossary.exactEnvelope("「崩坏星穹铁道」")).toBe("「Honkai: Star Rail」");
    expect(glossary.exact("仙舟「罗浮」")).toBe("The Xianzhou Luofu");
    expect(glossary.exact("匹诺康尼")).toBe("Penacony");
    expect(glossary.exact("艾莲")).toBe("Ellen");
    expect(glossary.exact("耀嘉音")).toBe("Astra Yao");
    expect(glossary.exact("托帕&账账")).toBe("Topaz & Numby");
    expect(glossary.exact("托帕")).toBe("Topaz");
    expect(glossary.exact("账账")).toBe("Numby");
    expect(glossary.exact("帕姆")).toBe("Pom-Pom");
    expect(glossary.exact("螺丝咕姆")).toBe("Screwllum");
    expect(glossary.exact("可可利亚")).toBe("Cocolia");
    expect(glossary.exact("奥帝•艾弗法")).toBe("Oti Alfalfa");
    expect(glossary.exact("阿哈")).toBe("Aha");
    expect(glossary.exact("太一")).toBe("Ena");
    expect(glossary.exact("「闭嘴」")).toBe("Shush");
    expect(glossary.exact("雅利洛-Ⅵ")).toBe("Jarilo-VI");
    expect(glossary.exact("行政区")).toBe("Administrative District");
    expect(glossary.exact("新艾利都")).toBe("New Eridu");
    expect(glossary.exact("雅努斯区")).toBe("Janus Quarter");
    expect(glossary.exact("罗斯凯利法")).toBe("Roscaelifer");
    expect(glossary.exact("天之算枢")).toBe("Celestial Nexus");
    expect(glossary.exact("绝区零")).toBe("Zenless Zone Zero");
    expect(glossary.exact("奥菲丝&「鬼火」")).toBe("Orphie & Magus");
    expect(glossary.exact("奥菲丝")).toBe("Orphie");
    expect(glossary.exact("「鬼火」")).toBe("Magus");
    expect(glossary.exact("德蕾琪娜")).toBe("Dracaene");
    expect(glossary.exact("艾尔妲")).toBe("Eldreda");
    expect(glossary.exact("林德薇恩")).toBe("Lindverne");
    expect(glossary.exact("挽昼")).toBe("Sunbringer");
    expect(glossary.exact("星见")).toBe("Hoshimi");
    expect(glossary.exact("伊埃斯")).toBe("Eous");
    expect(glossary.exact("「法厄同」")).toBe("Phaethon");
    expect(glossary.exact("卡洛丝·阿尔娜")).toBe("Carole Arna");
    expect(glossary.exact("梅若拉可司教")).toBe("Overseer Mevorakh");
    expect(glossary.exact("德蕾琪娜·挽昼")).toBe("Dracaene Sunbringer");
    expect(glossary.exact("庞培")).toBe("Pompey");
    expect(glossary.exact("星布谷地")).toBe("Petit Planet");
    expect(glossary.exact("云果")).toBe("Yunguo");
    expect(glossary.exact("艾莎莎尼")).toBe("Elsasani");
    expect(glossary.exact("莫白")).toBe("Mobai");
    expect(glossary.exact("鹊可")).toBe("Trixie");
    expect(glossary.exact("娜洛")).toBe("Nalo");
    expect(glossary.confidence("原神")).toBe(1);
    expect(glossary.confidence("原神")).toBeGreaterThanOrEqual(glossary.inlineConfidence);
    expect(glossary.inline("我喜欢玩原神。", "en")).toBe("我喜欢玩 Genshin Impact 。");
    expect(glossary.inline("我在玩崩坏：星穹铁道和绝区零。", "en")).toBe(
      "我在玩 Honkai: Star Rail 和 Zenless Zone Zero 。"
    );
    expect(glossary.exact("不存在")).toBeNull();
  });

  it("resolves duplicate Chinese names by game priority Genshin > HSR > ZZZ > Petit Planet", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    expect(glossary.gamePriority).toEqual([
      "genshin",
      "honkaiStarRail",
      "zenlessZoneZero",
      "petitPlanet",
    ]);
    const add = (gameId, zh, en) => {
      glossary.games[gameId].groups.generic.push([zh, en, 1]);
    };
    add("zenlessZoneZero", "重名测试", "ZZZ Name");
    add("petitPlanet", "重名测试", "Petit Name");
    add("honkaiStarRail", "重名测试", "HSR Name");
    add("genshin", "重名测试", "Genshin Name");
    add("zenlessZoneZero", "重名测试二", "ZZZ Name");
    add("petitPlanet", "重名测试二", "Petit Name");
    add("honkaiStarRail", "重名测试二", "HSR Name");
    expect(glossary.exact("重名测试")).toBe("Genshin Name");
    expect(glossary.inline("重名测试", "en")).toBe("Genshin Name");
    expect(glossary.exact("重名测试二")).toBe("HSR Name");
    expect(glossary.inline("重名测试二", "en")).toBe("HSR Name");
  });

  it("marks only low-ambiguity names for inline replacement", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;

    expect(glossary.confidence("胡桃")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("托帕")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("账账")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.isInline("托帕")).toBe(false);
    expect(glossary.isInline("账账")).toBe(false);
    expect(glossary.isInline("耀嘉音")).toBe(true);
    expect(glossary.isInline("奥菲丝")).toBe(true);
    expect(glossary.isInline("「鬼火」")).toBe(true);
    expect(glossary.isInline("德蕾琪娜")).toBe(true);
    expect(glossary.isInline("艾尔妲")).toBe(true);
    expect(glossary.isInline("林德薇恩")).toBe(true);
    expect(glossary.isInline("星见")).toBe(false);
    expect(glossary.isInline("伊埃斯")).toBe(true);
    expect(glossary.isInline("「法厄同」")).toBe(true);
    expect(glossary.isInline("庞培")).toBe(false);
    expect(glossary.isInline("牧羊人")).toBe(false);
    expect(glossary.isInline("帕姆")).toBe(false);
    expect(glossary.isInline("阿哈")).toBe(false);
    expect(glossary.isInline("螺丝咕姆")).toBe(true);
    expect(glossary.isInline("丰饶玄鹿")).toBe(true);
    expect(glossary.confidence("旅行者")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("奇偶·男性")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("神里")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("梦见月")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("将军")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("火")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("蒸发")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("枫丹")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("派蒙")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("女士")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("琅玕")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.confidence("天理")).toBeLessThan(glossary.inlineConfidence);
    expect(glossary.isInline("胡桃")).toBe(false);
    expect(glossary.isInline("神里")).toBe(false);
    expect(glossary.isInline("梦见月")).toBe(false);
    expect(glossary.isInline("鹿野院")).toBe(true);
    expect(glossary.isInline("神里绫华")).toBe(true);
    expect(glossary.isInline("雷电将军")).toBe(true);
    expect(glossary.isInline("火")).toBe(false);
    expect(glossary.isInline("火元素")).toBe(true);
    expect(glossary.isInline("超绽放")).toBe(true);
    expect(glossary.isInline("星扩散")).toBe(true);
    expect(glossary.isInline("枫丹")).toBe(false);
    expect(glossary.isInline("挪德卡莱")).toBe(true);
    expect(glossary.isInline("蒂莱尔")).toBe(true);
    expect(glossary.isInline("拉娜")).toBe(false);
    expect(glossary.isInline("婕德")).toBe(false);
    expect(glossary.isInline("移霄导天真君")).toBe(true);
    expect(glossary.isInline("葵可")).toBe(false);
    expect(glossary.isInline("原石")).toBe(false);
    expect(glossary.isInline("创世结晶")).toBe(true);
    expect(glossary.isInline("星琼")).toBe(false);
    expect(glossary.isInline("古老梦华")).toBe(true);
    expect(glossary.isInline("菲林")).toBe(false);
    expect(glossary.isInline("菲林底片")).toBe(true);
    expect(glossary.isInline("露芽")).toBe(false);
    expect(glossary.isInline("奇物海哨")).toBe(true);
    expect(glossary.isInline("天理的维系者")).toBe(true);

    expect(glossary.inline("我喜欢神里绫华和荒泷一斗。", "en")).toBe(
      "我喜欢 Kamisato Ayaka 和 Arataki Itto 。"
    );
    const masked = glossary.inlineProtected("我喜欢神里绫华和荒泷一斗。", "en");
    expect(masked).not.toContain("Kamisato");
    expect(masked).not.toContain("神里绫华");
    expect(masked).toMatch(/BTG[A-Z]{8}/);
    expect(glossary.restore(masked)).toBe("我喜欢 Kamisato Ayaka 和 Arataki Itto 。");
    expect(glossary.restore(masked.toLowerCase())).toBe("我喜欢 Kamisato Ayaka 和 Arataki Itto 。");
    expect(glossary.missingTokens(masked, "no token")).toBe(true);
    expect(glossary.missingTokens(masked, masked.toLowerCase())).toBe(false);
    expect(glossary.restore(glossary.inlineProtected("原神", "en"))).toBe("Genshin Impact");
    expect(glossary.inlineProtected("神里绫华", "fr")).toBe("神里绫华");
    expect(glossary.inline("我喜欢胡桃。", "en")).toBe("我喜欢胡桃。");
    expect(glossary.inline("神里和鹿野院", "en")).toBe("神里和 Shikanoin");
    expect(glossary.inline("鹿野院平藏", "en")).toBe("Shikanoin Heizou");
    expect(glossary.inline("沙尔·芬德尼尔", "en")).toBe("Sal Vindagnyr");
    expect(glossary.inline("释放火元素附着", "en")).toBe("释放 Pyro 附着");
    expect(glossary.inline("触发超绽放和月感电反应", "en")).toBe("触发 Hyperbloom 和 Lunar-Charged 反应");
    expect(glossary.inline("我喜欢神里绫华。", "fr")).toBe("我喜欢神里绫华。");
    expect(glossary.isEnglishTarget("en-US")).toBe(true);
    expect(glossary.isEnglishTarget("fr")).toBe(false);
  });

  it("matches legacy regex leftmost-longest semantics with a code-point trie", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    const inlineEntries = glossary.entries
      .filter(([, , confidence]) => confidence >= glossary.inlineConfidence)
      .map(([zh, en]) => [zh, en]);
    const byName = new Map(inlineEntries);
    const sorted = inlineEntries.slice().sort((a, b) =>
      b[0].length - a[0].length || a[0].localeCompare(b[0], "zh")
    );
    const escaped = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const legacyRegex = new RegExp(sorted.map(([zh]) => escaped(zh)).join("|"), "g");
    const legacyInline = (text, targetLanguage) => {
      const base = String(targetLanguage || "").trim().toLowerCase().split(/[-_]/)[0];
      if (base !== "en") return String(text || "");
      return String(text || "")
        .replace(legacyRegex, (match) => ` ${byName.get(match)} `)
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n[ \t]+/g, "\n")
        .replace(/^[ \t]+|[ \t]+$/g, "");
    };

    const samples = [
      "我喜欢神里绫华和荒泷一斗。",
      "鹿野院平藏和鹿野院",
      "沙尔·芬德尼尔和芬德尼尔",
      "德尔斐·皮托呢与沙尔·芬德尼尔",
      "  神里绫华  荒泷一斗  ",
      "神里绫华😀荒泷一斗",
      "神里绫华\n\n荒泷一斗",
      "梦见月瑞希和梦见月",
      inlineEntries.map(([zh]) => zh).join("、"),
      "我是胡桃，原神启动",
      "  hello   world  ",
    ];
    for (const sample of samples) {
      expect(glossary.inline(sample, "en")).toBe(legacyInline(sample, "en"));
    }
    for (const [zh, en] of inlineEntries) {
      expect(glossary.inline(zh, "en")).toBe(en);
      expect(glossary.restore(glossary.inlineProtected(zh, "en"))).toBe(en);
    }
  });

  it("matches only conservative balanced or terminal-punctuation envelopes", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    expect(glossary.exactEnvelope("胡桃。")).toBe("Hu Tao。");
    expect(glossary.exactEnvelope("胡桃！？")).toBe("Hu Tao！？");
    expect(glossary.exactEnvelope("胡桃...")).toBe("Hu Tao...");
    expect(glossary.exactEnvelope("「原神」")).toBe("「Genshin Impact」");
    expect(glossary.exactEnvelope("『胡桃』")).toBe("『Hu Tao』");
    expect(glossary.exactEnvelope("《胡桃》")).toBe("《Hu Tao》");
    expect(glossary.exactEnvelope("【胡桃】")).toBe("【Hu Tao】");
    expect(glossary.exactEnvelope("（沙尔·芬德尼尔）")).toBe("（Sal Vindagnyr）");
    expect(glossary.exactEnvelope("(胡桃)")).toBe("(Hu Tao)");
    expect(glossary.exactEnvelope('"胡桃"')).toBe('"Hu Tao"');
    expect(glossary.exactEnvelope("“胡桃”")).toBe("“Hu Tao”");
    expect(glossary.exactEnvelope("「胡桃！？」")).toBe("「Hu Tao！？」");
    expect(glossary.exactEnvelope("「胡桃」。")).toBe("「Hu Tao」。");
    expect(glossary.exactEnvelope("「胡桃」！")).toBe("「Hu Tao」！");
    expect(glossary.exactEnvelope("火元素！")).toBe("Pyro！");
    expect(glossary.exactEnvelope("「胡桃!」")).toBe("「Hu Tao!」");
    expect(glossary.exactEnvelope("「胡桃...」")).toBe("「Hu Tao...」");
    expect(glossary.exactEnvelope("「胡桃…」")).toBe("「Hu Tao…」");
    expect(glossary.exactEnvelope("胡桃.！")).toBe("Hu Tao.！");
    expect(glossary.exactEnvelope("胡桃!。")).toBe("Hu Tao!。");
    expect(glossary.exactEnvelope("（胡桃…）。")).toBe("（Hu Tao…）。");

    expect(glossary.exactEnvelope("原神")).toBeNull();
    expect(glossary.exactEnvelope("「原神")).toBeNull();
    expect(glossary.exactEnvelope("「胡桃")).toBeNull();
    expect(glossary.exactEnvelope("『胡桃」")).toBeNull();
    expect(glossary.exactEnvelope("谢谢胡桃。")).toBeNull();
    expect(glossary.exactEnvelope("胡桃。好吃")).toBeNull();
    expect(glossary.exactEnvelope("胡桃 ，")).toBeNull();
    expect(glossary.exactEnvelope("胡桃，")).toBeNull();
    expect(glossary.exactEnvelope("「胡桃」\n")).toBeNull();
    expect(glossary.exactEnvelope("「 胡桃 」")).toBeNull();
  });

  it("normalizes keys, inputs, and outputs with NFC only", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    const compat = "神里绫华";

    expect(glossary.exact(compat)).toBe("Kamisato Ayaka");
    expect(glossary.inline("我喜欢神里绫华。", "en")).toBe("我喜欢 Kamisato Ayaka 。");
    expect(glossary.inlineProtected(compat, "en")).toBe(glossary.inlineProtected("神里绫华", "en"));
    expect(glossary.restore(glossary.inlineProtected(compat, "en"))).toBe("Kamisato Ayaka");
    expect(glossary.exactEnvelope("「神里绫华」")).toBe("「Kamisato Ayaka」");

    expect(glossary.exact("沙尔・芬德尼尔")).toBeNull();
    expect(glossary.exact("沙尔·芬德尼尔")).toBe("Sal Vindagnyr");
    expect(glossary.inline("cafe\u0301 神里绫华", "en")).toBe("café Kamisato Ayaka");
    expect(glossary.inline("我喜欢か\u3099和神里绫华", "en")).toBe("我喜欢が和 Kamisato Ayaka");
    expect(glossary.inline("한 神里绫华", "en")).toBe("한 Kamisato Ayaka");

    expect(glossary.inline("Ｇｅｎｓｈｉｎ 神里绫华", "en")).toBe("Ｇｅｎｓｈｉｎ Kamisato Ayaka");
    expect(glossary.inline("① 神里绫华", "en")).toBe("① Kamisato Ayaka");
    expect(glossary.inline("ｶﾞ 神里绫华", "en")).toBe("ｶﾞ Kamisato Ayaka");
    expect(glossary.inline("ﬁ 神里绫华", "en")).toBe("ﬁ Kamisato Ayaka");

    expect(glossary.entries.every(([zh, en]) => zh === zh.normalize("NFC") && en === en.normalize("NFC"))).toBe(true);
    const inlineEntries = glossary.entries.filter(([, , confidence]) => confidence >= glossary.inlineConfidence);
    const uniqueInline = new Map(inlineEntries.map(([zh]) => [zh, glossary.inlineProtected(zh, "en")]));
    const tokens = new Set(uniqueInline.values());
    expect(tokens.size).toBe(uniqueInline.size);
    const singleToken = glossary.inlineProtected("原神", "en");
    expect(glossary.missingTokens(`${singleToken} ${singleToken}`, singleToken)).toBe(true);
    expect(glossary.missingTokens(`${singleToken} ${singleToken}`, `${singleToken} ${singleToken}`)).toBe(false);
  });

  it("has no existing slang or high-in-low-confidence collisions", () => {
    loadModules();
    const glossary = window.BTE.HoyoverseGlossary;
    const slangSandbox = {};
    new Function("window", slangSource)(slangSandbox);
    const slang = slangSandbox.BTE.Slang;
    const high = Array.from(
      new Set(glossary.entries.filter(([, , confidence]) => confidence >= glossary.inlineConfidence).map(([zh]) => zh))
    ).sort();
    const low = Array.from(
      new Set(glossary.entries.filter(([, , confidence]) => confidence < glossary.inlineConfidence).map(([zh]) => zh))
    ).sort();

    const highInsideLow = low.filter((lowKey) =>
      high.some((highKey) => highKey !== lowKey && lowKey.includes(highKey))
    );
    expect(highInsideLow).toEqual([]);
    expect(high.filter((key) => slang.inline(key, "en") !== key)).toEqual([]);
    expect(high.filter((key) => slang.line(key, "en", "comments") !== null)).toEqual([]);
  });
});

describe("HoYoverse glossary translation integration", () => {
  it("returns exact names directly only for English targets when enabled", async () => {
    const { manager, state } = createHarness({ glossary: true });

    const first = await manager.translateMany(["胡桃"], { area: "page" });
    expect(first[0]).toMatchObject({
      translation: "Hu Tao",
      engine: "glossary",
      fromCache: false,
    });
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

  it("prefers an exact glossary match over the UI dictionary and engine", async () => {
    const { manager, state } = createHarness({ glossary: true });
    window.languageManager = {
      getTranslation(text) {
        return text === "胡桃" ? "Walnut" : null;
      },
    };

    const out = await manager.translateMany(["胡桃"], { area: "page" });
    expect(out[0].translation).toBe("Hu Tao");
    expect(state.received).toEqual([]);
  });

  it("replaces high-confidence names inline but leaves ambiguous names to the engine", async () => {
    const { manager, state } = createHarness({
      glossary: true,
      handler: (texts) => texts.map(() => "Translated"),
    });

    const mixed = await manager.translateMany(["我喜欢神里绫华和荒泷一斗"], { area: "page" });
    expect(mixed[0].translation).toBe("Translated");
    const sent = state.received[0][0];
    expect(sent).not.toContain("神里绫华");
    expect(sent).toMatch(/BTG[A-Z]{8}/i);
    expect(window.BTE.HoyoverseGlossary.restore(sent)).toBe("我喜欢 Kamisato Ayaka 和 Arataki Itto");

    const ambiguous = await manager.translateMany(["我喜欢胡桃"], { area: "page" });
    expect(ambiguous[0].translation).toBe("Translated");
    expect(state.received.at(-1)).toEqual(["我喜欢胡桃"]);
  });

  it("resolves exact glossary hits before preprocessing and reports the normalized caption source", async () => {
    const { manager, state } = createHarness({ glossary: true });
    await manager.initialize();
    const original = manager.preprocessInputTextInfo.bind(manager);
    let prepCalls = 0;
    manager.preprocessInputTextInfo = (text, targetLanguage) => {
      prepCalls += 1;
      return original(text, targetLanguage);
    };
    const partials = [];

    const caption = await manager.translateMany([" 神里绫华 "], {
      area: "captions",
      targetLanguage: "en",
      sourceLanguage: "zh-CN",
      skipKnownTranslated: false,
      onPartial: (event) => partials.push(event),
    });
    expect(caption[0]).toMatchObject({
      translation: "Kamisato Ayaka",
      engine: "glossary",
      source: "glossary",
    });
    expect(partials).toEqual([
      { source: "神里绫华", translation: "Kamisato Ayaka", engine: "glossary" },
    ]);
    expect(prepCalls).toBe(0);

    const peek = manager.peekCached(" 胡桃 ", { area: "captions", targetLanguage: "en" });
    expect(peek).toMatchObject({ translation: "Hu Tao", engine: "glossary", source: "glossary" });
    expect(prepCalls).toBe(0);

    const mixed = await manager.translateMany(["我喜欢神里绫华"], {
      area: "page",
      targetLanguage: "en",
    });
    expect(prepCalls).toBe(1);
    expect(state.received).toHaveLength(1);
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(mixed[0].translation).toContain("Kamisato Ayaka");
    expect(mixed[0].translation).not.toMatch(/BTG[A-Z]{8}/i);
  });

  it("keeps the exact glossary result for a high-confidence name used as a full line", async () => {
    const { manager, state } = createHarness({ glossary: true });
    await manager.initialize();

    const prepared = manager.preprocessInputText("神里绫华", "en");
    expect(prepared).toMatch(/BTG[A-Z]{8}/);
    expect(window.BTE.HoyoverseGlossary.restore(prepared)).toBe("Kamisato Ayaka");
    const out = await manager.translateMany(["神里绫华"], { area: "page" });
    expect(out[0]).toMatchObject({ translation: "Kamisato Ayaka", engine: "glossary" });
    expect(state.received).toEqual([]);
  });

  it("protects canonical inline terms from engine rewriting and casing", async () => {
    const { manager, state } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => text.replace("我喜欢", "I like").toLowerCase()),
    });

    const out = await manager.translateMany(["我喜欢原神"], { area: "page" });
    expect(state.received[0][0]).not.toContain("Genshin Impact");
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/i);
    expect(out[0].translation).toBe("I like Genshin Impact");

    const cachedValues = Array.from(manager.sessionCache.values(), (entry) => entry.value);
    expect(cachedValues).toContain("I like Genshin Impact");
    expect(cachedValues.every((value) => !/BTG[A-Z]{8}/i.test(value))).toBe(true);
  });

  it("retries with direct English if an engine drops a protected token", async () => {
    const { manager, state } = createHarness({
      glossary: true,
      handler: (texts) => texts[0].includes("BTG")
        ? texts.map(() => "Token lost")
        : texts.map((text) => text.replace("我喜欢", "I like")),
    });

    const out = await manager.translateMany(["我喜欢神里绫华"], { area: "page" });
    expect(out[0].translation).toBe("I like Kamisato Ayaka");
    expect(state.received).toHaveLength(2);
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(state.received[1][0]).toBe("我喜欢 Kamisato Ayaka");
  });

  it("resolves canonical term vowel sounds for English article grammar", async () => {
    const { manager } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => text.replace("我释放", "I cast a")),
    });

    const out = await manager.translateMany(["我释放元素反应"], { area: "page" });
    expect(out[0].translation).toBe("I cast an Elemental Reaction");
  });

  it("keeps known-output matching independent from source preprocessing", async () => {
    const { manager, state } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => text.replace("我喜欢", "I like")),
    });

    manager.rememberKnownTranslated("I like Genshin Impact", "en");
    expect(manager.knownOutputs.get("en").set.has("I like Genshin Impact")).toBe(true);

    const skipped = await manager.translateMany(["I like Genshin Impact"], { area: "page" });
    expect(skipped[0].translation).toBeNull();
    expect(state.received).toEqual([]);

    const translated = await manager.translateMany(["我喜欢原神"], { area: "page" });
    expect(translated[0].translation).toBe("I like Genshin Impact");
    expect(state.received).toHaveLength(1);

    manager.rememberKnownTranslated("I like 神里绫华", "en");
    const known = manager.knownOutputs.get("en").set;
    expect(known.has("I like 神里绫华")).toBe(true);
    expect(Array.from(known).some((value) => /BTG[A-Z]{8}/i.test(value))).toBe(false);

    await manager.translateMany(["I like Genshin Impact"], {
      area: "captions",
      skipKnownTranslated: false,
    });
    expect(state.received.at(-1)).toEqual(["I like Genshin Impact"]);
  });

  it("keeps protected glossary tokens out of shouting detection and case repair", async () => {
    const { manager } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => `I REALLY LOVE ${text}`),
    });
    await manager.initialize();
    new Function("window", slangSource)(window);

    const completed = await manager.translateMany(["原神yyds"], { area: "page", targetLanguage: "en" });
    expect(completed[0].translation).toBe("Genshin Impact the GOAT");

    const caps = await manager.translateMany(["我喜欢神里绫华"], { area: "page", targetLanguage: "en" });
    expect(caps[0].translation).toBe("I really love 我喜欢 Kamisato Ayaka");
  });

  it("does not cache incomplete glossary retries and isolates unrelated failures", async () => {
    const first = createHarness({
      glossary: true,
      handler: (texts) => (texts[0].includes("BTG") ? texts.map(() => "X 好玩") : [null]),
    });
    const out = await first.manager.translateMany(["原神好玩"], { area: "page", targetLanguage: "en" });
    expect(out[0].translation).toBeNull();
    expect(first.state.received).toHaveLength(2);
    const maskedKey = `v1::google@2::auto::en::${first.state.received[0][0]}`;
    expect(first.manager.sessionCache.has(maskedKey)).toBe(false);
    expect(first.manager.memoryCache.has(maskedKey)).toBe(false);
    expect(
      Array.from(first.manager.sessionCache.values()).some((entry) =>
        String(entry.value || "").includes("X 好玩")
      )
    ).toBe(false);

    const second = createHarness({
      glossary: true,
      handler: (texts) => {
        if (texts.length === 2) return ["X 好玩", null];
        throw new Error("retry unavailable");
      },
    });
    const mixed = await second.manager.translateMany(["原神好玩", "另一个"], {
      area: "page",
      targetLanguage: "en",
    });
    expect(mixed.map((item) => item.translation)).toEqual([null, null]);
    expect(second.state.received).toHaveLength(2);
    const [firstText, secondText] = second.state.received[0];
    expect(secondText).toBe("另一个");
    const firstKey = `v1::google@2::auto::en::${firstText}`;
    const secondKey = "v1::google@2::auto::en::另一个";
    expect(second.manager.sessionCache.has(firstKey)).toBe(false);
    expect(second.manager.sessionCache.get(secondKey)?.value).toBe("__BTE_NO_TRANSLATION__");
    expect(second.manager.failureBackoff.has(secondKey)).toBe(false);
  });

  it("reports unmasked partial sources and remembers exact/completed glossary outputs", async () => {
    const { manager } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => `Translated:${text}`),
    });
    await manager.initialize();
    const partials = [];
    const result = await manager.translateMany(
      ["神里绫华荒泷一斗", "我喜欢神里绫华", "原神"],
      { area: "page", targetLanguage: "en", onPartial: (event) => partials.push(event) }
    );

    expect(result[0].translation).toBe("Kamisato Ayaka Arataki Itto");
    expect(result[1].translation).toBe("Translated:我喜欢 Kamisato Ayaka");
    expect(result[2].translation).toBe("Genshin Impact");
    expect(partials.every((event) => !/BTG[A-Z]{8}/i.test(event.source))).toBe(true);
    expect(partials.find((event) => event.translation === "Kamisato Ayaka Arataki Itto")?.source).toBe(
      "神里绫华荒泷一斗"
    );
    expect(partials.find((event) => event.translation === "Genshin Impact")?.source).toBe("原神");
    expect(partials.find((event) => event.engine === "google")?.source).toBe("我喜欢神里绫华");
    expect(manager.isKnownTranslated("Genshin Impact", "en")).toBe(true);
    expect(manager.isKnownTranslated("Kamisato Ayaka Arataki Itto", "en")).toBe(true);
  });

  it("does not treat NFC normalization alone as an applied glossary replacement", async () => {
    const { manager, state } = createHarness({
      glossary: true,
      handler: (texts) => texts.map((text) => `Engine:${text}`),
    });
    await manager.initialize();
    const input = "Ti\u00ea\u0301ng Vi\u00ea\u0323t";
    const prepared = manager.preprocessInputTextInfo(input, "en");
    expect(prepared.glossaryApplied).toBe(false);
    expect(prepared.text).toBe("Tiếng Việt");
    expect(manager.peekCached(input, { area: "page", targetLanguage: "en" }).translation).toBeNull();

    const out = await manager.translateMany([input], { area: "page", targetLanguage: "en" });
    expect(state.received).toEqual([["Tiếng Việt"]]);
    expect(out[0]).toMatchObject({
      translation: "Engine:Tiếng Việt",
      engine: "google",
      source: "google",
    });
  });

  it("prefers Bilibili chat slang over exact low-confidence glossary entries", async () => {
    const { manager } = createHarness({ glossary: true });
    await manager.initialize();
    new Function("window", slangSource)(window);

    const comments = await manager.translateMany(["草", "草！", "「草」"], {
      area: "comments",
      targetLanguage: "en",
    });
    expect(comments.map((item) => item.translation)).toEqual(["lol", "lol", "lol"]);
    expect(comments[0]).toMatchObject({ engine: "local", source: "local" });
    expect(manager.peekCached("草", { area: "comments", targetLanguage: "en" })).toMatchObject({
      translation: "lol",
      engine: "local",
    });

    const page = await manager.translateMany(["草"], { area: "page", targetLanguage: "en" });
    expect(page[0]).toMatchObject({ translation: "Dendro", engine: "glossary" });
    const high = await manager.translateMany(["原神"], { area: "comments", targetLanguage: "en" });
    expect(high[0]).toMatchObject({ translation: "Genshin Impact", engine: "glossary" });
  });

  it("normalizes compatibility forms through exact, envelope, and inline translation paths", async () => {
    const { manager, state } = createHarness({ glossary: true });
    const direct = await manager.translateMany(["神里绫华"], { area: "page", targetLanguage: "en" });
    expect(direct[0]).toMatchObject({ translation: "Kamisato Ayaka", engine: "glossary" });
    expect(manager.peekCached("「神里绫华」", { area: "page", targetLanguage: "en" })).toMatchObject({
      translation: "\"Kamisato Ayaka\"",
      engine: "glossary",
    });
    expect(state.received).toEqual([]);

    const mixed = await manager.translateMany(["我喜欢神里绫华"], { area: "page", targetLanguage: "en" });
    expect(state.received).toHaveLength(1);
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(state.received[0][0]).not.toContain("神");
    expect(mixed[0].translation).toContain("Kamisato Ayaka");
  });

  it("handles conservative outer-punctuation envelopes without engines", async () => {
    const { manager, state } = createHarness({ glossary: true });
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
      "「胡桃!」",
      "「胡桃...」",
      "胡桃.！",
      "（胡桃…）。",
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
    expect(out[8].translation).toBe("\"Hu Tao!\"");
    expect(out[9].translation).toBe("\"Hu Tao...\"");
    expect(out[10].translation).toBe("Hu Tao.!");
    expect(out[11].translation).toBe("(Hu Tao…).");
    expect(out[12].engine).toBe("google");
    expect(out[13].engine).toBe("google");
    expect(partials.filter((event) => event.engine === "glossary")).toHaveLength(12);
    expect(partials[0].source).toBe("胡桃。");
    expect(state.received).toEqual([["胡桃，", "谢谢胡桃。"]]);

    expect(manager.peekCached("胡桃。", { area: "page", targetLanguage: "en" })).toMatchObject({
      translation: "Hu Tao.",
      engine: "glossary",
      source: "glossary",
    });
    expect(manager.peekCached("「原神」", { area: "page", targetLanguage: "en" })).toMatchObject({
      translation: "\"Genshin Impact\"",
      engine: "glossary",
      source: "glossary",
    });

    const captionEvents = [];
    const caption = await manager.translateMany(["「胡桃」。"], {
      area: "captions",
      sourceLanguage: "zh-CN",
      skipKnownTranslated: false,
      targetLanguage: "en",
      onPartial: (event) => captionEvents.push(event),
    });
    expect(caption[0].translation).toBe("\"Hu Tao\".");
    expect(captionEvents).toEqual([
      { source: "「胡桃」。", translation: "\"Hu Tao\".", engine: "glossary" },
    ]);
  });

  it("locks preprocessing order: counts, glossary inline, slang, then spacing/whitespace", async () => {
    const { manager, state } = createHarness({
      glossary: true,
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
    expect(window.BTE.HoyoverseGlossary.restore(prepared)).toBe("TEN-K Kamisato Ayaka");

    const spaced = manager.preprocessInputText("  神里绫华2024  ", "en");
    expect(window.BTE.HoyoverseGlossary.restore(spaced)).toBe("Kamisato Ayaka 2024");

    const translated = await manager.translateMany(["我喜欢神里绫华"], { area: "page" });
    expect(state.received[0][0]).not.toContain("SLANG");
    expect(state.received[0][0]).not.toContain("神里绫华");
    expect(state.received[0][0]).toMatch(/BTG[A-Z]{8}/);
    expect(translated[0].translation).toBe("I like Kamisato Ayaka");
  });

  it("returns a completed inline-glossary line without calling the engine", async () => {
    const { manager, state } = createHarness({ glossary: true });

    const combined = await manager.translateMany(["神里绫华荒泷一斗"], { area: "page" });
    expect(combined[0]).toMatchObject({
      translation: "Kamisato Ayaka Arataki Itto",
      engine: "glossary",
      fromCache: false,
    });

    const punctuated = await manager.translateMany(["神里绫华、荒泷一斗"], { area: "page" });
    expect(punctuated[0].translation).toBe("Kamisato Ayaka, Arataki Itto");

    const withNumber = await manager.translateMany(["神里绫华2024"], { area: "page" });
    expect(withNumber[0].translation).toBe("Kamisato Ayaka 2024");

    expect(manager.peekCached("神里绫华荒泷一斗", { area: "page" })).toMatchObject({
      translation: "Kamisato Ayaka Arataki Itto",
      engine: "glossary",
    });
    expect(state.received).toEqual([]);
  });
});
