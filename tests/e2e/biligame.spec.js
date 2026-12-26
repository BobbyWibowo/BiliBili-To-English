import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("translates general content on biligame.com subdomains", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        enabledServices: ["google"],
        learn: { glossary: false },
        cache: {
          enabled: true,
          ttlMs: 365 * 24 * 60 * 60 * 1000,
          maxEntries: 80000,
          maxBytes: 10 * 1024 * 1024,
        },
      },
    });
  });

  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  const putResponse = await popup.evaluate(async () => {
    return await new Promise((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: "bte:cachePut",
          entries: [
            { key: "v1::google@2::auto::en::游戏资讯", value: "Game News", ttlMs: 60 * 60 * 1000 },
            { key: "v1::google@2::auto::en::角色介绍", value: "Character Intro", ttlMs: 60 * 60 * 1000 },
          ],
        },
        resolve
      );
    });
  });
  expect(putResponse).toMatchObject({ ok: true });

  const routes = new Map([
    ["https://wiki.biligame.com/**", "游戏资讯"],
    ["https://game.biligame.com/**", "角色介绍"],
  ]);
  for (const [pattern, text] of routes) {
    await extension.context.route(pattern, (route) => {
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html><body><div id="content">${text}</div></body></html>`,
      });
    });
  }

  const wiki = await extension.context.newPage();
  await wiki.goto("https://wiki.biligame.com/example/Test");
  await expect(wiki.locator("#content")).toHaveText("Game News");

  const game = await extension.context.newPage();
  await game.goto("https://game.biligame.com/test");
  await expect(game.locator("#content")).toHaveText("Character Intro");
});
