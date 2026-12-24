import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_LIVE !== "1", "Live Bilibili tests are opt-in; run npm run test:e2e:live");

test("translates a probe on the live Bilibili homepage with the built extension", async ({ extension }) => {
  test.skip(extension.browser === "firefox", "Playwright Firefox cannot navigate moz-extension pages");
  test.skip(!extension.hasAuthCookies, "Private Bilibili cookies are required for the live homepage test");
  test.skip(extension.target !== "built", "Live checks run against the built local-unsigned artifact");

  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        enabledServices: ["google"],
        learn: { hoyoverseGlossary: false },
        cache: { enabled: false },
      },
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(3000);
  const recommendations = await page.locator('a[href*="/video/BV"]').count();
  expect(recommendations).toBeGreaterThan(0);

  await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.id = "bte-live-probe";
    probe.textContent = "你好世界";
    probe.style.cssText = "position:fixed;top:80px;left:80px;z-index:2147483647;background:#fff;color:#000;padding:8px;";
    document.body.appendChild(probe);
  });

  await page.waitForFunction(
    () => {
      const el = document.getElementById("bte-live-probe");
      return !!el && el.textContent.trim().length > 0 && !/[\u4e00-\u9fff]/.test(el.textContent);
    },
    { timeout: 60000 }
  );
  const translated = (await page.locator("#bte-live-probe").textContent())?.trim() || "";
  expect(translated).not.toBe("你好世界");
});
