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
      hoyoverseGlossary: "HoYoverse glossary",
      serviceOrderHint: "Drag to reorder. Enabled services are tried from top to bottom.",
      serviceRequired: "Keep at least one service enabled.",
    });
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
