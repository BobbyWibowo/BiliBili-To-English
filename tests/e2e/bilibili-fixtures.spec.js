import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("translates a Bilibili-like homepage, trending links, attributes, and shadow comments", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        enabledServices: ["google"],
        learn: { hoyoverseGlossary: false },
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
    const entries = [
      {
        key: "v1::google@2::auto::en::今年你在B站全勤了吗",
        value: "Did you hit every day on Bilibili this year?",
        ttlMs: 60 * 60 * 1000,
      },
      { key: "v1::google@2::auto::en::胡桃", value: "Hu Tao", ttlMs: 60 * 60 * 1000 },
    ];
    return await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "bte:cachePut", entries }, resolve);
    });
  });
  expect(putResponse).toMatchObject({ ok: true });

  await extension.context.route("https://www.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: [
        "<!doctype html><html><body>",
        "<section class=\"bili-video-card\">",
        "<a id=\"video-link\" href=\"https://www.bilibili.com/video/BV1test\" title=\"胡桃\">",
        "<div id=\"video-title\" class=\"bili-video-card__info--tit\">今年你在B站全勤了吗</div>",
        "<img id=\"video-img\" alt=\"胡桃\" src=\"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==\">",
        "</a></section>",
        "<section class=\"sticky\"><div class=\"bili-dyn-search-trendings\"><div class=\"trending-list\">",
        "<a id=\"trending-link\" class=\"trending\" href=\"https://search.bilibili.com/all?keyword=test\">",
        "<div class=\"prefix\">1</div><div class=\"text\">今年你在B站全勤了吗</div>",
        "</a></div></div></section>",
        "<bili-comments></bili-comments>",
        "<script>",
        "class BiliComments extends HTMLElement {",
        "  connectedCallback() {",
        "    const root = this.attachShadow({ mode: 'open' });",
        "    const item = document.createElement('div');",
        "    item.className = 'reply-content';",
        "    item.textContent = '胡桃';",
        "    root.appendChild(item);",
        "  }",
        "}",
        "customElements.define('bili-comments', BiliComments);",
        "</script>",
        "</body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/");
  await expect(page.locator("#video-title")).toHaveText("Did you hit every day on Bilibili this year?");
  await expect(page.locator("#video-link")).toHaveAttribute("title", "Hu Tao");
  await expect(page.locator("#video-img")).toHaveAttribute("alt", "Hu Tao");
  await expect(page.locator("#trending-link .text")).toHaveText("Did you hit every day on Bilibili this year?");
  await expect(page.locator("#trending-link")).toHaveAttribute(
    "title",
    "Did you hit every day on Bilibili this year?"
  );
  await expect
    .poll(async () => page.locator("bili-comments").evaluate((el) => el.shadowRoot?.textContent || ""))
    .toBe("Hu Tao");
});
