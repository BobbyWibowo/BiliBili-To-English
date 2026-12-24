import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("renders ordered service checkboxes, slide-in service settings, and toggles above Service", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));

  await expect(popup.locator("#serviceList .service-name")).toHaveText([
    "Google Translate",
    "Microsoft Translator (Web)",
    "Yandex Translate",
    "Azure AI Translator",
    "DeepL",
    "Baidu Translate",
    "Youdao Translate",
    "Naver Papago",
  ]);
  await expect(popup.locator("#serviceCheck-google")).toBeChecked();
  await expect(popup.locator("#serviceCheck-microsoft")).toBeChecked();
  await expect(popup.locator("#serviceCheck-yandex")).toBeChecked();
  for (const id of ["azure", "deepl", "baidu", "youdao", "papago"]) {
    await expect(popup.locator(`#serviceCheck-${id}`)).not.toBeChecked();
  }
  await expect(popup.locator("#serviceList .service-item .needs-badge")).toHaveCount(5);

  await expect(popup.locator("section.service-settings")).toHaveCount(0);
  await expect(popup.locator("#servicesMenuRow")).toBeVisible();
  await expect(popup.locator("#deeplMenuRow")).toHaveCount(0);
  await expect(popup.locator("#baiduMenuRow")).toHaveCount(0);
  await expect(popup.locator("#youdaoMenuRow")).toHaveCount(0);
  await expect(popup.locator("#papagoMenuRow")).toHaveCount(0);
  await expect(popup.locator("#panelServices")).not.toHaveClass(/open/);
  await expect(popup.locator("#azureApiKey")).toHaveCount(1);
  await expect(popup.locator("#panelDeepl")).toHaveCount(0);
  await expect(popup.locator("#panelBaidu")).toHaveCount(0);
  await expect(popup.locator("#panelYoudao")).toHaveCount(0);
  await expect(popup.locator("#panelPapago")).toHaveCount(0);
  await expect(popup.locator("#deeplOptimize")).toHaveCount(0);
  await expect(popup.locator("#baiduOptimize")).toHaveCount(0);
  await expect(popup.locator("#youdaoOptimize")).toHaveCount(0);
  await expect(popup.locator("#papagoOptimize")).toHaveCount(0);
  await expect(popup.locator("#optimizeUsage")).toHaveCount(1);
  await expect(popup.locator("#deeplFallbackGoogle")).toHaveCount(0);
  await expect(popup.locator("#deeplFallback")).toHaveCount(0);
  await expect(popup.locator("#baiduFallback")).toHaveCount(0);
  await expect(popup.locator("#youdaoFallback")).toHaveCount(0);
  await expect(popup.locator("#papagoFallback")).toHaveCount(0);
  await expect(popup.locator("#errModalAuto")).toHaveCount(0);

  const togglesAboveService = await popup.evaluate(() => {
    const enable = document.getElementById("enableBtn");
    const bilingual = document.getElementById("bilingualBtn");
    const services = document.getElementById("serviceList");
    return {
      enable: !!(enable.compareDocumentPosition(services) & Node.DOCUMENT_POSITION_FOLLOWING),
      bilingual: !!(bilingual.compareDocumentPosition(services) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  expect(togglesAboveService).toEqual({ enable: true, bilingual: true });
});

test("persists reordered services and checkbox changes in list order", async ({ extension }) => {
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));

  await popup.locator("#serviceCheck-deepl").check();
  await expect(popup.locator("#servicesMenuRow")).toBeVisible();
  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return [stored.serviceOrder, stored.enabledServices];
  }).toEqual([
    ["google", "microsoft", "yandex", "azure", "deepl", "baidu", "youdao", "papago"],
    ["google", "microsoft", "yandex", "deepl"],
  ]);

  await popup
    .locator('.service-item[data-service="microsoft"] .service-handle')
    .dragTo(popup.locator('.service-item[data-service="google"]'), {
      targetPosition: { x: 10, y: 2 },
    });
  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return [stored.serviceOrder.slice(0, 2), stored.enabledServices];
  }).toEqual([
    ["microsoft", "google"],
    ["microsoft", "google", "yandex", "deepl"],
  ]);
  await expect(popup.locator("#serviceList .service-name")).toHaveText([
    "Microsoft Translator (Web)",
    "Google Translate",
    "Yandex Translate",
    "Azure AI Translator",
    "DeepL",
    "Baidu Translate",
    "Youdao Translate",
    "Naver Papago",
  ]);

  await popup.locator('.service-item[data-service="google"] .service-handle').focus();
  await popup.keyboard.press("ArrowUp");
  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return stored.serviceOrder.slice(0, 2);
  }).toEqual(["google", "microsoft"]);

  await popup.locator("#servicesMenuRow").click();
  await expect(popup.locator("#panelServices")).toHaveClass(/open/);
  await expect(popup.locator("#azureApiKey")).toBeVisible();
  await expect(popup.locator("#azureRegion")).toBeVisible();
  await expect(popup.locator("#deeplKey")).toBeVisible();
  await expect(popup.locator("#deeplEndpoint")).toBeVisible();
  await expect(popup.locator("#baiduAppid")).toBeVisible();
  await expect(popup.locator("#baiduPlan")).toBeVisible();
  await expect(popup.locator("#youdaoAppKey")).toBeVisible();
  await expect(popup.locator("#papagoClientId")).toBeVisible();
  await expect(popup.locator("#panelServices .needs-badge")).toHaveCount(0);
  await expect(popup.locator('section.card [data-i18n="azureNote"]')).toBeVisible();
  await expect(popup.locator('section.card [data-i18n="azureNote"]')).toContainText("F0 free tier");
  await expect(popup.locator('section.card [data-i18n="baiduNote"]')).toBeVisible();
  await expect(popup.locator('section.card [data-i18n="baiduNote"]')).toContainText("fanyi-api.baidu.com");
  await expect(popup.locator('section.card [data-i18n="youdaoNote"]')).toBeVisible();
  await expect(popup.locator('section.card [data-i18n="youdaoNote"]')).toContainText("ai.youdao.com");
  await expect(popup.locator('section.card [data-i18n="papagoNote"]')).toBeVisible();
  await expect(popup.locator('section.card [data-i18n="papagoNote"]')).toContainText("Naver Cloud console");
  await expect(popup.locator('section.card [data-i18n="optimizeNote"]')).toBeVisible();
  await expect(popup.locator('section.card [data-i18n="optimizeNote"]')).toHaveText(
    "Only applies when Azure AI Translator, DeepL, Baidu, Youdao, or Naver Papago is enabled."
  );
  await expect(popup.locator("label.switch:has(#optimizeUsage)")).toBeVisible();
  const optimizeAtBottom = await popup.evaluate(() => {
    const papago = document.getElementById("papagoClientSecret");
    const optimize = document.getElementById("optimizeUsage");
    return !!(papago.compareDocumentPosition(optimize) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(optimizeAtBottom).toBe(true);

  await popup.locator("label.switch:has(#optimizeUsage)").click();
  await expect.poll(async () => {
    const stored = await popup.evaluate(async () => {
      return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
    });
    return {
      optimizeUsage: stored.optimizeUsage,
      deeplOptimize: stored.deepl?.optimizeUsage,
      baiduOptimize: stored.baidu?.optimizeUsage,
      baiduPlan: stored.baidu?.plan,
    };
  }).toEqual({ optimizeUsage: true, deeplOptimize: undefined, baiduOptimize: undefined, baiduPlan: "standard" });
  await popup.locator("#panelServices [data-close]").click();
  await expect(popup.locator("#panelServices")).not.toHaveClass(/open/);
});

test("does not persist when the last enabled service is unchecked", async ({ extension }) => {
  await extension.serviceWorker.evaluate(async () => {
    await chrome.storage.sync.set({
      bteSettingsV2: {
        enabled: true,
        targetLanguage: "en",
        enabledServices: ["google"],
      },
    });
  });
  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#serviceCheck-google")).toBeChecked();

  await popup.locator("#serviceCheck-google").click();
  await expect(popup.locator("#saveHint")).toHaveText("Keep at least one service enabled.");
  await expect(popup.locator("#serviceCheck-google")).toBeChecked();
  const stored = await popup.evaluate(async () => {
    return (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2;
  });
  expect(stored.enabledServices).toEqual(["google"]);
});
