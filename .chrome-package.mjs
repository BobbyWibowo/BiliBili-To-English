import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const command = process.argv[2] || "build";
if (command !== "build") {
  console.error("Usage: node .chrome-package.mjs build");
  process.exit(1);
}

const FORBIDDEN_DIRECTORIES = new Set([
  "tests",
  "glossaries",
  ".github",
  ".kilo",
  ".kilocode",
  "node_modules",
  "coverage",
  "playwright-report",
  "test-results",
  "web-ext-artifacts",
  "unsigned-dist",
  "signed-dist",
  "release",
]);
const FORBIDDEN_FILES = new Set([
  ".gitignore",
  ".gitattributes",
  ".web-ext-config.mjs",
  "web-ext-config.mjs",
  ".chrome-package.mjs",
  ".firefox-package.mjs",
  ".web-extension-id",
  "package.json",
  "package-lock.json",
  "eslint.config.js",
  "vitest.config.js",
  "playwright.config.js",
  ".eslintcache",
  "README.md",
  "README.ru.md",
  "README.zh-CN.md",
  "CONTRIBUTING.md",
  "bilibili-cookies.json",
]);
function assertSafePackage(dir) {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full);
      if (entry.isDirectory()) {
        if (FORBIDDEN_DIRECTORIES.has(entry.name)) {
          throw new Error(`Refusing to package forbidden directory: ${relative}`);
        }
        stack.push(full);
        continue;
      }
      if (
        FORBIDDEN_FILES.has(entry.name) ||
        entry.name === ".env" ||
        entry.name.startsWith(".env.")
      ) {
        throw new Error(`Refusing to package forbidden file: ${relative}`);
      }
    }
  }
}

const overrideVersion = process.env.BTE_BUILD_VERSION || "";
const entries = [
  "manifest.json",
  "background.js",
  "main.js",
  "popup.html",
  "popup.js",
  "LICENSE",
  "captions",
  "dom",
  "languages",
  "settings",
  "translation",
  ...readdirSync(rootDir).filter((name) => /^icon.*\.png$/i.test(name)),
];

const outputDir = path.join(rootDir, "web-ext-artifacts", "chrome-local-unsigned");
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });
for (const entry of entries) {
  cpSync(path.join(rootDir, entry), path.join(outputDir, entry), { recursive: true });
}
assertSafePackage(outputDir);
const manifestPath = path.join(outputDir, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (overrideVersion) manifest.version = overrideVersion;
// Chrome ignores Firefox-only manifest blocks; keep the built Chrome manifest clean.
delete manifest.browser_specific_settings;
if (manifest.background && typeof manifest.background === "object") {
  delete manifest.background.scripts;
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`Built Chrome local-unsigned extension at ${outputDir}`);
