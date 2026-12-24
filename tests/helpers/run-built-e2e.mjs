import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  return result.status === 0;
}

const buildOk =
  run(process.execPath, [".firefox-package.mjs", "build"]) &&
  run(process.execPath, [".chrome-package.mjs", "build"]);
if (!buildOk) process.exit(1);

const playwrightCli = path.join(rootDir, "node_modules", "@playwright", "test", "cli.js");
const extraArgs = process.argv.slice(2);
const chromiumOk = run(process.execPath, [playwrightCli, "test", ...extraArgs], {
  BTE_E2E_TARGET: "built",
  BTE_E2E_BROWSER: "chromium",
});
const firefoxOk = run(process.execPath, [playwrightCli, "test", ...extraArgs], {
  BTE_E2E_TARGET: "built",
  BTE_E2E_BROWSER: "firefox",
});
if (!chromiumOk || !firefoxOk) process.exit(1);
