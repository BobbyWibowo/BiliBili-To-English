import { test, expect } from "../helpers/fixtures.js";

test("loads the service worker and popup", async ({ extension }) => {
  test.skip(extension.browser === "firefox", "Playwright Firefox cannot navigate moz-extension pages");
  expect(extension.extensionId).toBeTruthy();

  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#languageDropdownBtn")).toBeVisible();
  await expect(popup.locator("#enableBtn")).toBeVisible();
  await expect(popup.locator("#serviceList")).toBeVisible();
  await expect(popup.locator("#serviceList .service-item")).toHaveCount(8);
});

test("loads the expected built local-unsigned manifest", async ({ extension }) => {
  expect(extension.manifest.permissions).not.toContain("activeTab");
  expect(extension.manifest.host_permissions).toContain("https://*.bilivideo.com/*");
  expect(extension.manifest.host_permissions).toContain("https://*.biligame.com/*");
  expect(extension.manifest.host_permissions).toContain("https://biligame.com/*");
  expect(extension.manifest.content_scripts[0].matches).toContain("https://*.biligame.com/*");
  expect(extension.manifest.content_scripts.every((entry) => entry.matches.every((match) => match.startsWith("https://")))).toBe(true);
  if (extension.browser === "firefox" && extension.target === "built") {
    expect(extension.extensionId).toBe("bilibili-to-english-local-unsigned@bobbywibowo.dev");
    expect(extension.manifest.browser_specific_settings.gecko.id).toBe(
      "bilibili-to-english-local-unsigned@bobbywibowo.dev"
    );
  }
});

test("injects content scripts on a BiliBili page", async ({ extension }) => {
  await extension.context.route("https://www.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: [
        "<!doctype html>",
        "<html><head><title>BTE test</title></head>",
        "<body><div id=\"app\"></div></body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/video/BV1xx411c7mD");
  await expect.poll(async () => {
    return page.locator("style[data-bte-owned='1']").count();
  }).toBeGreaterThan(0);
});
