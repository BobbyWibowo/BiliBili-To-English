import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import vm from "node:vm";

const source = readFileSync(resolve(process.cwd(), "translation/hoyoverseGlossary.js"), "utf8");
const dataSources = [
  "translation/glossaries/genshin.js",
  "translation/glossaries/honkai-star-rail.js",
  "translation/glossaries/zenless-zone-zero.js",
  "translation/glossaries/petit-planet.js",
].map((file) => readFileSync(resolve(process.cwd(), file), "utf8"));

function loadGlossary(extraEntries = 0) {
  let genshinSource = dataSources[0];
  if (extraEntries > 0) {
    const rows = [];
    for (let index = 0; index < extraEntries; index += 1) {
      const zh = `龘${String.fromCharCode(0x4e00 + Math.floor(index / 200))}${String.fromCharCode(0x4e00 + (index % 200))}`;
      rows.push(`        [${JSON.stringify(zh)}, ${JSON.stringify(`Synthetic-${index}`)}, 0.97],`);
    }
    const updated = genshinSource.replace(
      "      generic: [\n",
      `      synthetic: [\n${rows.join("\n")}\n      ],\n      generic: [\n`
    );
    if (updated === genshinSource) throw new Error("Could not inject synthetic entries");
    genshinSource = updated;
  }
  const code = [genshinSource, ...dataSources.slice(1), source].join("\n");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  return sandbox.window.BTE.HoyoverseGlossary;
}

function buildLegacy(glossary) {
  const inline = glossary.entries
    .filter(([, , confidence]) => confidence >= glossary.inlineConfidence)
    .map(([zh, en]) => [zh, en]);
  const sorted = inline.slice().sort((a, b) =>
    b[0].length - a[0].length || a[0].localeCompare(b[0], "zh")
  );
  const map = new Map(inline);
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(sorted.map(([zh]) => escape(zh)).join("|"), "g");
  return (text) =>
    String(text || "")
      .replace(regex, (match) => ` ${map.get(match)} `)
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/^[ \t]+|[ \t]+$/g, "");
}

const article = [
  "我喜欢神里绫华和荒泷一斗，也喜欢原神。",
  "鹿野院平藏和鹿野院都很厉害。",
  "今天抽到了胡桃，原神启动！",
  "蒙德、璃月、稻妻、须弥、枫丹、纳塔、挪德卡莱、至冬。",
  "火元素、水元素、风元素、雷元素、草元素、冰元素、岩元素。",
  "蒸发、融化、超载、超导、冻结、碎冰、感电、扩散、燃烧、绽放、超绽放、烈绽放。",
  "这是一段没有术语的普通中文说明文字，用来测试没有命中的扫描路径。",
  "A plain English line with no glossary terms at all.",
].join("\n");
const corpus = Array.from({ length: 64 }, () => article).join("\n");
const iterations = 80;

function bench(fn) {
  for (let index = 0; index < 10; index += 1) fn(corpus);
  const started = performance.now();
  let checksum = 0;
  for (let index = 0; index < iterations; index += 1) checksum += fn(corpus).length;
  const elapsed = performance.now() - started;
  return { ms: Number(elapsed.toFixed(1)), checksum };
}

for (const extra of [0, 500, 2000]) {
  const glossary = loadGlossary(extra);
  const trie = bench((text) => glossary.inline(text, "en"));
  const protectedTrie = bench((text) => glossary.restore(glossary.inlineProtected(text, "en")));
  const legacy = bench(buildLegacy(glossary));
  const inlineCount = glossary.entries.filter(([, , confidence]) => confidence >= glossary.inlineConfidence).length;
  console.log(
    JSON.stringify({
      extraEntries: extra,
      inlineCount,
      corpusChars: corpus.length,
      iterations,
      trieMs: trie.ms,
      trieProtectedRestoreMs: protectedTrie.ms,
      legacyRegexMs: legacy.ms,
    })
  );
}
