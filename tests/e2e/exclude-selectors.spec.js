import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("persists excluded CSS selectors from Extras", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  await popup.locator('[data-open="panelExtras"]').click();
  await expect(popup.locator("#panelExtras")).toHaveClass(/open/);

  const input = popup.locator("#excludeSelectorsInput");
  await expect(input).toHaveValue("");
  await input.fill(".bpx-player-auxiliary .dm-info-date\n#sidebar .timestamp");
  await input.press("Tab");

  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      const local = await chrome.storage.local.get("bteExcludeSelectors");
      return local.bteExcludeSelectors;
    });
    return stored;
  }).toEqual([".bpx-player-auxiliary .dm-info-date", "#sidebar .timestamp"]);
  const syncSettings = await popup.evaluate(async () => {
    return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
  });
  expect(syncSettings.excludeSelectors).toBeUndefined();
});

test("leaves excluded elements and their attributes untranslated", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        excludeSelectors: [".excluded"],
        learn: { hoyoverseGlossary: true },
      },
    });
  });

  await extension.context.route("https://www.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: [
        "<!doctype html><html><body>",
        "<div id=\"excluded\" class=\"excluded\">胡桃</div>",
        "<div id=\"excluded-child\" class=\"excluded\"><span>胡桃</span></div>",
        "<div id=\"excluded-attr\" class=\"excluded\" title=\"胡桃\"></div>",
        "<div id=\"included\">胡桃</div>",
        "</body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/");
  await expect(page.locator("#included")).toHaveText("Hu Tao");
  await expect(page.locator("#excluded")).toHaveText("胡桃");
  await expect(page.locator("#excluded-child span")).toHaveText("胡桃");
  await expect(page.locator("#excluded-attr")).toHaveAttribute("title", "胡桃");
});
