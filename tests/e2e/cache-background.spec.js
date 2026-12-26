import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("serves persistent cache from background and clears it from popup", async ({ extension }) => {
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
            {
              key: "v1::google@2::auto::en::测试文本",
              value: "Cached text",
              ttlMs: 60 * 60 * 1000,
            },
          ],
        },
        resolve
      );
    });
  });
  expect(putResponse).toMatchObject({ ok: true });
  await expect.poll(async () => popup.locator("#cacheCount").textContent()).toBe("1 / 80,000");
  await expect(popup.locator("#cacheSize")).toContainText("/ 10 MB");

  let engineRequests = 0;
  await extension.context.route("https://translate.googleapis.com/**", (route) => {
    engineRequests += 1;
    return route.fulfill({ status: 500, contentType: "text/plain", body: "unexpected engine request" });
  });
  await extension.context.route("https://www.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body><div id=\"target\">测试文本</div></body></html>",
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/");
  await expect(page.locator("#target")).toHaveText("Cached text");
  expect(engineRequests).toBe(0);

  await popup.locator('[data-open="panelSettings"]').click();
  await popup.locator("#clearCacheBtn").click();
  await expect(popup.locator("#cacheCount")).toHaveText("0 / 80,000");
  const remainingKeys = await extension.serviceWorker.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all).filter((key) => key.startsWith("bteCache") || key === "btePersistentCacheV2");
  });
  expect(remainingKeys).toEqual([]);
});
