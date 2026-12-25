import { test, expect } from "../helpers/fixtures.js";

test.skip(() => process.env.BTE_E2E_BROWSER === "firefox", "Playwright Firefox cannot navigate moz-extension pages");

test("checks the fork rolling release for updates", async ({ extension }) => {
  const requested = [];
  await extension.context.route("https://api.github.com/repos/**", async (route) => {
    const url = route.request().url();
    requested.push(url);
    if (url === "https://api.github.com/repos/BobbyWibowo/BiliBili-To-English/releases/tags/firefox-build") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          tag_name: "firefox-build",
          body: "Rolling build\n<!-- firefox-build-version:99.0.0.1 -->\n",
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  const popup = await extension.context.newPage();
  await popup.goto(extension.url("popup.html"));
  await expect(popup.locator("#enableLabel")).toHaveText("Translation on");
  await expect(popup.locator("#updateBanner")).toHaveClass(/show/);
  await expect(popup.locator("#updateBannerSub")).toContainText("99.0.0.1");
  expect(requested).toContain(
    "https://api.github.com/repos/BobbyWibowo/BiliBili-To-English/releases/tags/firefox-build"
  );
  expect(requested.every((url) => url.includes("BobbyWibowo/BiliBili-To-English"))).toBe(true);
});
