import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("persists the HoYoverse glossary option from Extras", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  await expect(popup.locator('[data-i18n="hoyoverseGlossaryHint"]')).toHaveText(
    "Replaces HoYoverse game titles, names, and terms with their official English terms. Only when translating to English."
  );
  await popup.locator('[data-open="panelExtras"]').click();
  await expect(popup.locator("#panelExtras")).toHaveClass(/open/);

  const toggle = popup.locator("#hoyoverseGlossaryToggle");
  await expect(toggle).not.toBeChecked();
  await popup.locator("label.switch:has(#hoyoverseGlossaryToggle)").click();
  await expect(toggle).toBeChecked();

  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return stored?.learn?.hoyoverseGlossary;
  }).toBe(true);
});

test("shows exact HoYoverse names on a BiliBili page without a network engine", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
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
        "<div id=\"target\">胡桃</div>",
        "<div id=\"element\">火元素</div>",
        "<div id=\"reaction\">超绽放</div>",
        "<div id=\"nation\">挪德卡莱</div>",
        "<div id=\"npc\">马科修斯</div>",
        "<div id=\"game\">原神</div>",
        "<div id=\"star-rail\">崩坏：星穹铁道</div>",
        "<div id=\"zzz\">绝区零</div>",
        "<div id=\"petit\">星布谷地</div>",
        "<div id=\"combo\">神里绫华荒泷一斗</div>",
        "<div id=\"punct\">胡桃。</div>",
        "<div id=\"wrapped\">「原神」</div>",
        "<div id=\"compat\">神里绫华</div>",
        "</body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/");
  await expect(page.locator("#target")).toHaveText("Hu Tao");
  await expect(page.locator("#element")).toHaveText("Pyro");
  await expect(page.locator("#reaction")).toHaveText("Hyperbloom");
  await expect(page.locator("#nation")).toHaveText("Nod-Krai");
  await expect(page.locator("#npc")).toHaveText("Marchosius");
  await expect(page.locator("#game")).toHaveText("Genshin Impact");
  await expect(page.locator("#star-rail")).toHaveText("Honkai: Star Rail");
  await expect(page.locator("#zzz")).toHaveText("Zenless Zone Zero");
  await expect(page.locator("#petit")).toHaveText("Petit Planet");
  await expect(page.locator("#combo")).toHaveText("Kamisato Ayaka Arataki Itto");
  await expect(page.locator("#punct")).toHaveText("Hu Tao.");
  await expect(page.locator("#wrapped")).toHaveText("\"Genshin Impact\"");
  await expect(page.locator("#compat")).toHaveText("Kamisato Ayaka");
});
