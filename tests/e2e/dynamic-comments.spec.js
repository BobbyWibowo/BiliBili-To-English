import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("translates in-place dynamic comments when shadow roots attach after insertion", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        enabledServices: ["google"],
        learn: { hoyoverseGlossary: false },
        cache: { enabled: true, ttlMs: 60 * 60 * 1000, maxEntries: 1000, maxBytes: 1024 * 1024 },
      },
    });
  });

  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  const putResponse = await popup.evaluate(async () => {
    const entries = [
      { key: "v1::google@2::auto::en::评论", value: "Comment", ttlMs: 60 * 60 * 1000 },
      { key: "v1::google@2::auto::en::胡桃", value: "Hu Tao", ttlMs: 60 * 60 * 1000 },
    ];
    return await new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "bte:cachePut", entries }, resolve);
    });
  });
  expect(putResponse).toMatchObject({ ok: true });
  await popup.close();

  await extension.context.route("https://t.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: [
        "<!doctype html><html><body>",
        "<div class=\"bili-dyn-list\"><div class=\"bili-dyn-item\">",
        "<button id=\"open-comment\" class=\"bili-dyn-action comment\">评论</button>",
        "<div id=\"comment-slot\"></div>",
        "</div></div>",
        "<script>",
        "document.getElementById('open-comment').addEventListener('click', () => {",
        "  const host = document.createElement('bili-comments');",
        "  document.getElementById('comment-slot').appendChild(host);",
        "  setTimeout(() => {",
        "    const root = host.attachShadow({ mode: 'open' });",
        "    const thread = document.createElement('bili-comment-thread-renderer');",
        "    root.appendChild(thread);",
        "    setTimeout(() => {",
        "      const threadRoot = thread.attachShadow({ mode: 'open' });",
        "      const reply = document.createElement('div');",
        "      reply.className = 'reply-content';",
        "      reply.textContent = '胡桃';",
        "      threadRoot.appendChild(reply);",
        "    }, 40);",
        "  }, 40);",
        "});",
        "</script>",
        "</body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://t.bilibili.com/");
  await page.locator("#open-comment").click();
  await expect
    .poll(
      async () =>
        page.locator("bili-comments").evaluate((el) => {
          const thread = el.shadowRoot?.querySelector("bili-comment-thread-renderer");
          return thread?.shadowRoot?.textContent?.trim() || "";
        }),
      { timeout: 1500 }
    )
    .toBe("Hu Tao");
});
