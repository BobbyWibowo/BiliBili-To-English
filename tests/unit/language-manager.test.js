import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const enSource = readFileSync(resolve(process.cwd(), "languages/en.js"), "utf8");
const frSource = readFileSync(resolve(process.cwd(), "languages/fr.js"), "utf8");
const managerSource = readFileSync(resolve(process.cwd(), "languages/languageManager.js"), "utf8");

let previousChrome;

function loadLanguageManager(selectedLanguage) {
  previousChrome = globalThis.chrome;
  globalThis.chrome = {
    storage: {
      sync: {
        async get() {
          return selectedLanguage ? { selectedLanguage } : {};
        },
      },
    },
  };
  const en = new Function("window", `${enSource}\nreturn enDictionary;`)(window);
  const fr = new Function("window", `${frSource}\nreturn frDictionary;`)(window);
  new Function("window", "enDictionary", "frDictionary", managerSource)(window, en, fr);
  return window.languageManager;
}

afterEach(() => {
  if (previousChrome === undefined) delete globalThis.chrome;
  else globalThis.chrome = previousChrome;
  previousChrome = undefined;
  delete window.languageManager;
});

describe("LanguageManager", () => {
  it("looks up exact, normalized, and punctuation-wrapped dictionary entries", () => {
    const manager = loadLanguageManager();
    expect(manager.getTranslation("我关注的主播")).toBe("Following");
    expect(manager.getTranslation(" 我关注的主播！")).toBe("Following");
    expect(manager.getTranslation("不存在")).toBeNull();
    expect(manager.getTranslation("")).toBeNull();
    expect(manager.getTranslation(null)).toBeNull();
  });

  it("switches dictionaries and rejects unsupported languages", () => {
    const manager = loadLanguageManager();
    expect(manager.switchLanguage("fr")).toBe(true);
    expect(manager.getCurrentLanguage()).toBe("fr");
    expect(manager.getTranslation("我关注的主播")).toBe("Suivis");
    expect(manager.switchLanguage("xx")).toBe(false);
    expect(manager.getCurrentLanguage()).toBe("fr");
  });

  it("loads the saved language during initialization", async () => {
    const manager = loadLanguageManager("fr");
    await manager.initialize();
    expect(manager.getCurrentLanguage()).toBe("fr");
    expect(manager.getCurrentLanguageName()).toBe("Français");
  });
});
