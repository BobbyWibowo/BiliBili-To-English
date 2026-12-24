import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Mocked background fetch test targets Chromium extension routing");

test("uses Azure Translator as a standalone service with key/region and no web fallback", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        serviceOrder: ["azure", "google", "microsoft", "yandex", "deepl", "baidu", "youdao", "papago"],
        enabledServices: ["azure"],
        azure: { apiKey: "test-key", region: "eastus" },
        learn: { hoyoverseGlossary: false, properNouns: false, fitText: false },
        cache: { enabled: false },
      },
    });
  });

  const azureRequests = [];
  const webRequests = [];
  await extension.context.route("https://api.cognitive.microsofttranslator.com/**", async (route) => {
    azureRequests.push({
      url: route.request().url(),
      headers: route.request().headers(),
      body: route.request().postData(),
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{ translations: [{ text: "Hello", to: "en" }] }]),
    });
  });
  for (const pattern of ["https://www.bing.com/**", "https://edge.microsoft.com/**"]) {
    await extension.context.route(pattern, async (route) => {
      webRequests.push(route.request().url());
      await route.fulfill({ status: 500, contentType: "text/plain", body: "unexpected" });
    });
  }
  await extension.context.route("https://t.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body><main><p id=\"source\">你好</p></main></body></html>",
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://t.bilibili.com/");
  await expect.poll(async () => page.locator("#source").textContent(), { timeout: 8000 }).toBe("Hello");
  expect(azureRequests).toHaveLength(1);
  const request = azureRequests[0];
  expect(request.url).toContain("api.cognitive.microsofttranslator.com/translate");
  expect(request.url).toContain("api-version=3.0");
  expect(request.url).toContain("to=en");
  expect(request.url).not.toContain("from=");
  expect(request.headers["ocp-apim-subscription-key"]).toBe("test-key");
  expect(request.headers["ocp-apim-subscription-region"]).toBe("eastus");
  expect(JSON.parse(request.body)).toEqual([{ text: "你好" }]);
  expect(webRequests).toEqual([]);
});

test("falls back to the next enabled service when Azure fails without using Microsoft Web", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        serviceOrder: ["azure", "google", "microsoft", "yandex", "deepl", "baidu", "youdao", "papago"],
        enabledServices: ["azure", "google"],
        azure: { apiKey: "test-key", region: "eastus" },
        learn: { hoyoverseGlossary: false, properNouns: false, fitText: false },
        cache: { enabled: false },
      },
    });
  });

  const webRequests = [];
  const googleRequests = [];
  await extension.context.route("https://api.cognitive.microsofttranslator.com/**", (route) => {
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "401000", message: "invalid key" } }),
    });
  });
  await extension.context.route("https://translate.googleapis.com/**", (route) => {
    googleRequests.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([[["Hello"]]]),
    });
  });
  for (const pattern of ["https://www.bing.com/**", "https://edge.microsoft.com/**"]) {
    await extension.context.route(pattern, (route) => {
      webRequests.push(route.request().url());
      return route.fulfill({ status: 500, contentType: "text/plain", body: "unexpected" });
    });
  }
  await extension.context.route("https://t.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body><main><p id=\"source\">你好</p></main></body></html>",
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://t.bilibili.com/");
  await expect.poll(async () => page.locator("#source").textContent(), { timeout: 8000 }).toBe("Hello");
  expect(googleRequests).toHaveLength(1);
  expect(webRequests).toEqual([]);
});
