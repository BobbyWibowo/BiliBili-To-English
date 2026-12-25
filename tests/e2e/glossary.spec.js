import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

const bundleA = {
  schema: "bte-glossary",
  schemaVersion: 1,
  id: "fixture-a",
  name: "Fixture A",
  entries: [
    { source: "原神", target: "Genshin Impact" },
    { source: "胡桃", target: "Hu Tao", confidence: 0.35 },
    { source: "神里绫华", target: "Kamisato Ayaka", confidence: 0.95 },
    { source: "荒泷一斗", target: "Arataki Itto", confidence: 0.95 },
    { source: "火元素", target: "Pyro", confidence: 0.9 },
    { source: "沙尔·芬德尼尔", target: "Sal Vindagnyr", confidence: 0.88 },
    { source: "重名", target: "A Name" },
  ],
};

const bundleB = {
  schema: "bte-glossary",
  schemaVersion: 1,
  id: "fixture-b",
  name: "Fixture B",
  entries: [{ source: "重名", target: "B Name" }],
};

test("imports, prioritizes, toggles, and removes glossaries from the Glossaries panel", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  await expect(popup.locator("#panelGlossaries")).not.toHaveClass(/open/);
  await expect(popup.locator("#panelExtras")).not.toHaveClass(/open/);
  await popup.locator('[data-open="panelGlossaries"]').click();
  await expect(popup.locator("#panelGlossaries")).toHaveClass(/open/);

  const tooltipInfo = popup.locator("#panelGlossaries .info").first();
  await tooltipInfo.hover();
  const tooltip = tooltipInfo.locator(".tip");
  await expect(tooltip).toHaveClass(/below/);
  const [tooltipBox, headerBox] = await Promise.all([
    tooltip.boundingBox(),
    popup.locator("#panelGlossaries .panel-head").boundingBox(),
  ]);
  expect(tooltipBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);

  const toggle = popup.locator("#glossaryToggle");
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeDisabled();
  await expect(popup.locator("#glossaryList")).toContainText("No glossaries imported.");
  await expect(popup.locator("#glossaryLimits")).toContainText("50 glossaries");
  await expect(popup.locator("#glossaryBrowseBtn")).toHaveText("Browse glossaries");
  await expect(popup.locator("#panelGlossaries .card #glossaryBrowseBtn")).toHaveCount(0);
  const browseAfterList = await popup.evaluate(() => {
    const list = document.getElementById("glossaryList");
    const browse = document.getElementById("glossaryBrowseBtn");
    return !!(list.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(browseAfterList).toBe(true);
  await extension.context.route(
    "https://github.com/BobbyWibowo/BiliBili-To-English/tree/main/glossaries",
    (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Glossaries</h1>" })
  );
  const [repoPage] = await Promise.all([
    extension.context.waitForEvent("page"),
    popup.locator("#glossaryBrowseBtn").click(),
  ]);
  await expect.poll(() => repoPage.url()).toBe(
    "https://github.com/BobbyWibowo/BiliBili-To-English/tree/main/glossaries"
  );
  await repoPage.close();
  await popup.bringToFront();

  await popup.locator("#glossaryFileInput").setInputFiles([
    { name: "fixture-a.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bundleA)) },
    { name: "fixture-b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bundleB)) },
  ]);
  await expect(popup.locator(".glossary-item")).toHaveCount(2);
  await expect(popup.locator(".glossary-name")).toHaveText(["Fixture A", "Fixture B"]);
  await expect(popup.locator(".glossary-stats")).toHaveText(["Entries: 7", "Entries: 1"]);
  await expect(toggle).toBeEnabled();

  await popup.locator("label.switch:has(#glossaryToggle)").click();
  await expect(toggle).toBeChecked();
  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return {
      enabled: stored?.learn?.glossary,
      order: (stored?.glossaries || []).map((item) => item.id),
    };
  }).toEqual({ enabled: true, order: ["fixture-a", "fixture-b"] });

  const storedBundles = await popup.evaluate(async () => {
    return (await chrome.storage.local.get("bteGlossariesV1")).bteGlossariesV1;
  });
  expect(Object.keys(storedBundles).sort()).toEqual(["fixture-a", "fixture-b"]);

  const second = popup.locator(".glossary-item").nth(1);
  await second.locator(".glossary-handle").dragTo(popup.locator(".glossary-item").first(), {
    targetPosition: { x: 10, y: 2 },
  });
  await expect(popup.locator(".glossary-name")).toHaveText(["Fixture B", "Fixture A"]);
  await expect.poll(async () => {
    return popup.evaluate(async () => {
      const stored = (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
      return (stored?.glossaries || []).map((item) => item.id);
    });
  }).toEqual(["fixture-b", "fixture-a"]);

  await extension.context.route("https://www.bilibili.com/**", (route) => {
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: [
        "<!doctype html><html><body>",
        "<div id=\"target\">胡桃</div>",
        "<div id=\"element\">火元素</div>",
        "<div id=\"nation\">沙尔·芬德尼尔</div>",
        "<div id=\"game\">原神</div>",
        "<div id=\"combo\">神里绫华荒泷一斗</div>",
        "<div id=\"punct\">胡桃。</div>",
        "<div id=\"wrapped\">「原神」</div>",
        "<div id=\"compat\">神里绫华</div>",
        "<div id=\"conflict\">重名</div>",
        "</body></html>",
      ].join(""),
    });
  });

  const page = await extension.context.newPage();
  await page.goto("https://www.bilibili.com/");
  await expect(page.locator("#target")).toHaveText("Hu Tao");
  await expect(page.locator("#element")).toHaveText("Pyro");
  await expect(page.locator("#nation")).toHaveText("Sal Vindagnyr");
  await expect(page.locator("#game")).toHaveText("Genshin Impact");
  await expect(page.locator("#combo")).toHaveText("Kamisato Ayaka Arataki Itto");
  await expect(page.locator("#punct")).toHaveText("Hu Tao.");
  await expect(page.locator("#wrapped")).toHaveText("\"Genshin Impact\"");
  await expect(page.locator("#compat")).toHaveText("Kamisato Ayaka");
  await expect(page.locator("#conflict")).toHaveText("B Name");

  await popup.bringToFront();
  const firstItem = popup.locator(".glossary-item").first();
  await firstItem.locator(".glossary-checkbox").click();
  await expect.poll(async () => {
    return popup.evaluate(async () => {
      const stored = (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
      return (stored?.glossaries || []).map((item) => item.enabled);
    });
  }).toEqual([false, true]);

  await popup.locator(".glossary-item").first().locator(".glossary-remove").click();
  await expect(popup.locator(".glossary-item")).toHaveCount(1);
  await expect(popup.locator(".glossary-name")).toHaveText("Fixture A");
  const remaining = await popup.evaluate(async () => {
    return (await chrome.storage.local.get("bteGlossariesV1")).bteGlossariesV1;
  });
  expect(Object.keys(remaining)).toEqual(["fixture-a"]);

  await popup.locator(".glossary-item").first().locator(".glossary-remove").click();
  await expect(popup.locator("#glossaryList")).toContainText("No glossaries imported.");
  await expect(toggle).toBeDisabled();
  await expect(toggle).not.toBeChecked();
});

test("opens the Glossaries panel as a full options page", async ({ extension }) => {
  const manifest = await extension.serviceWorker.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.options_ui).toEqual({ page: "popup.html", open_in_tab: true });

  const page = await extension.context.newPage();
  await page.goto(extension.url("popup.html#glossaries"));
  await expect(page.locator("#enableLabel")).toHaveText("Translation on");
  await expect(page.locator("html")).toHaveClass(/standalone/);
  await expect(page.locator(".view-panel.open")).toHaveCount(1);
  await expect(page.locator("#panelGlossaries")).toHaveClass(/open/);
  await expect(page.locator("#panelSettings")).not.toHaveClass(/open/);

  await page.locator("#panelGlossaries [data-close]").click();
  await expect(page.locator(".view-panel.open")).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("");

  await page.locator("#settingsBtn").click();
  await expect(page.locator(".view-panel.open")).toHaveCount(1);
  await expect(page.locator("#panelSettings")).toHaveClass(/open/);
  expect(new URL(page.url()).hash).toBe("#settings");
  await page.locator("#panelSettings [data-close]").click();
  await expect(page.locator(".view-panel.open")).toHaveCount(0);

  await page.locator('[data-open="panelGlossaries"]').click();
  await expect(page.locator(".view-panel.open")).toHaveCount(1);
  await expect(page.locator("#panelGlossaries")).toHaveClass(/open/);
  expect(new URL(page.url()).hash).toBe("#glossaries");
});

test("keeps Glossaries as a slide-in in the action popup and opens the importer tab from Import JSON", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.addInitScript(() => {
    Object.defineProperty(chrome.tabs, "getCurrent", {
      configurable: true,
      value(callback) {
        callback(undefined);
        return undefined;
      },
    });
  });
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  await popup.locator('[data-open="panelGlossaries"]').click();
  await expect(popup.locator("#panelGlossaries")).toHaveClass(/open/);
  await expect(popup.locator("html")).not.toHaveClass(/standalone/);
  await expect(popup.locator("#glossaryImportBtn")).toHaveText("Import JSON in new tab");

  const [optionsPage] = await Promise.all([
    extension.context.waitForEvent("page"),
    popup.locator("#glossaryImportBtn").click(),
  ]);
  await optionsPage.waitForLoadState("domcontentloaded");
  expect(optionsPage.url()).toBe(extension.url("popup.html#glossaries"));
  await expect(optionsPage.locator("html")).toHaveClass(/standalone/);
  await expect(optionsPage.locator("#panelGlossaries")).toHaveClass(/open/);
  await expect(optionsPage.locator("#glossaryImportBtn")).toHaveText("Import JSON");
});
