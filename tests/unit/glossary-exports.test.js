import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const glossarySource = readFileSync(resolve(process.cwd(), "translation/glossary.js"), "utf8");

function loadGlossary() {
  window.BTE = {};
  new Function("window", glossarySource)(window);
  return window.BTE.Glossary;
}

const games = [
  { file: "genshin", id: "genshin-glossary" },
  { file: "honkai-star-rail", id: "honkai-star-rail-glossary" },
  { file: "zenless-zone-zero", id: "zenless-zone-zero-glossary" },
  { file: "petit-planet", id: "petit-planet-glossary" },
];

describe("tracked glossary exports", () => {
  it("ships valid universal bundles and matching FluentRead TSV exports", () => {
    const glossary = loadGlossary();
    const bteDir = resolve(process.cwd(), "glossaries", "bte");
    const fluentDir = resolve(process.cwd(), "glossaries", "fluentread");
    expect(readdirSync(bteDir).sort()).toEqual(games.map((game) => `${game.id}.json`).sort());
    expect(readdirSync(fluentDir).sort()).toEqual(games.map((game) => `${game.id}.tsv`).sort());
    for (const game of games) {
      const bundle = glossary.validateBundle(
        JSON.parse(readFileSync(resolve(bteDir, `${game.id}.json`), "utf8"))
      );
      expect(bundle.id).toBe(game.id);
      expect(bundle.targetLanguage).toBe("en");
      const inlineCount = bundle.entries.filter((entry) => entry.confidence >= glossary.inlineConfidence).length;
      const tsvLines = readFileSync(resolve(fluentDir, `${game.id}.tsv`), "utf8").trimEnd().split("\n");
      expect(tsvLines[0]).toBe("source\ttarget\tsrc_lng\ttgt_lng");
      expect(tsvLines).toHaveLength(inlineCount + 1);
      for (const line of tsvLines.slice(1)) {
        const fields = line.split("\t");
        expect(fields).toHaveLength(4);
        expect(fields[2]).toBe("zh-CN");
        expect(fields[3]).toBe("en");
      }
    }
  });

  it("matches the local knowledge base when it is present", () => {
    const kbDir = resolve(process.cwd(), ".kilo", "knowledge");
    if (!existsSync(kbDir)) return;
    for (const game of games) {
      const kbPath = resolve(kbDir, `${game.file}-glossary.json`);
      if (!existsSync(kbPath)) continue;
      const kb = JSON.parse(readFileSync(kbPath, "utf8"));
      const exportPath = resolve(process.cwd(), "glossaries", "bte", `${game.id}.json`);
      const bundle = JSON.parse(readFileSync(exportPath, "utf8"));
      const expected = [];
      for (const group of kb.group_order) {
        for (const term of kb.groups[group].terms) {
          expected.push({ source: term.zh, target: term.en, confidence: term.confidence });
        }
      }
      expect(bundle.entries.map(({ source, target, confidence }) => ({ source, target, confidence }))).toEqual(expected);
      expect(bundle.entries).toHaveLength(kb.term_count);
    }
  });
});
