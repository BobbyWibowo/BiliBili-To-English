import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "languages/popupI18n.js"), "utf8");

describe("popup i18n locale parity", () => {
  it("keeps every locale on the same key set as English", () => {
    window.BTE = {};
    new Function("window", source)(window);
    const locales = window.popupI18n;
    const baseKeys = Object.keys(locales.en).sort();
    for (const [locale, entries] of Object.entries(locales)) {
      expect(Object.keys(entries).sort(), locale).toEqual(baseKeys);
    }
    expect(locales.en).toMatchObject({
      glossary: "Glossaries",
      glossaryHint: "Import glossary JSON files to replace known Chinese terms before sending text to translation services.",
      glossaryImport: "Import JSON",
      glossaryImportTab: "Import JSON in new tab",
      glossaryBrowse: "Browse glossaries",
      glossaryLimits: "Limits: up to 50 glossaries, 10,000 entries each, 50,000 entries total, and 5 MB per JSON file.",
      glossaryEmpty: "No glossaries imported.",
      glossaryEntries: "Entries: {count}",
      serviceOrderHint: "Drag to reorder. Enabled services are tried from top to bottom.",
      serviceRequired: "Keep at least one service enabled.",
      notOnBili: "Open a Bilibili or Biligame page to see translations.",
    });
    expect(locales.en.hoyoverseGlossary).toBeUndefined();
    expect(locales.en.fallbackGoogle).toBeUndefined();
    expect(locales.en.fallbackMicrosoft).toBeUndefined();
    expect(locales.en.svcAuto).toBeUndefined();
    expect(locales.ru).toMatchObject({
      svcRateLimited: "достиг лимита запросов",
      svcCooldown: "приостановлен",
      svcUnavailable: "недоступен",
      svcNotConfigured: "не настроен",
      updTitle: "Доступно обновление",
      updAvailable: "Доступна версия {v}",
      updTo: "Обновить до {v}",
      svcGoogle: "Google Переводчик",
    });
    delete window.BTE;
  });
});
