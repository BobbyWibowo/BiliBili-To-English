import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const command = process.argv[2];
const keepGeckoId = process.argv.includes("--keep-id");
if (command !== "build" && command !== "sign") {
  console.error("Usage: node .firefox-package.mjs <build|sign> [--keep-id]");
  process.exit(2);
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
const LOCAL_UNSIGNED_GECKO_ID = "bilibili-to-english-local-unsigned@bobbywibowo.dev";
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

const stagingDir = mkdtempSync(path.join(os.tmpdir(), "bte-firefox-"));
try {
  for (const entry of entries) {
    cpSync(path.join(rootDir, entry), path.join(stagingDir, entry), { recursive: true });
  }
  assertSafePackage(stagingDir);
  const manifestPath = path.join(stagingDir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (overrideVersion) manifest.version = overrideVersion;
  if (command === "build" && !keepGeckoId) {
    manifest.browser_specific_settings = manifest.browser_specific_settings || {};
    manifest.browser_specific_settings.gecko = manifest.browser_specific_settings.gecko || {};
    manifest.browser_specific_settings.gecko.id = LOCAL_UNSIGNED_GECKO_ID;
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const buildLabel = command === "build" ? "local unsigned" : "signed";
  console.log(`Packaging Firefox ${buildLabel} build as ${manifest.browser_specific_settings.gecko.id} version ${manifest.version}`);

  const localWebExt = path.join(rootDir, "node_modules", "web-ext", "bin", "web-ext.js");
  const useLocalWebExt = existsSync(localWebExt);
  const webExtArgs = [
    command,
    "--no-config-discovery",
    "--source-dir",
    stagingDir,
    "--artifacts-dir",
    path.join(rootDir, "web-ext-artifacts"),
    "--no-input",
  ];
  if (command === "build") webExtArgs.push("--overwrite-dest");
  if (command === "sign") {
    webExtArgs.push(
      "--channel",
      "unlisted",
      "--timeout",
      process.env.BTE_SIGN_TIMEOUT || "600000",
      "--approval-timeout",
      process.env.BTE_SIGN_APPROVAL_TIMEOUT || "3600000"
    );
  }
  const runner = useLocalWebExt ? process.execPath : process.platform === "win32" ? "npx.cmd" : "npx";
  const args = useLocalWebExt
    ? [localWebExt, ...webExtArgs]
    : ["--yes", "web-ext@10.10.0", ...webExtArgs];

  const result = spawnSync(runner, args, {
    cwd: rootDir,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status || 1;
} finally {
  rmSync(stagingDir, { recursive: true, force: true });
}
