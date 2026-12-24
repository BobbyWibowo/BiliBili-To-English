import { chromium, firefox } from "@playwright/test";
import JSZip from "jszip";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectToFirefox } from "../../node_modules/web-ext/lib/firefox/rdp-client.js";
import { RemoteFirefox } from "../../node_modules/web-ext/lib/firefox/remote.js";
import { applyPrivateCookies } from "./auth.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOCAL_UNSIGNED_GECKO_ID = "bilibili-to-english-local-unsigned@bobbywibowo.dev";

function targetName() {
  return process.env.BTE_E2E_TARGET === "built" ? "built" : "source";
}

function browserName() {
  return process.env.BTE_E2E_BROWSER === "firefox" ? "firefox" : "chromium";
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch (_error) {
    return false;
  }
}

async function readManifestFromDir(dir) {
  return JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8"));
}

async function readManifestFromZip(zipPath) {
  const zip = await JSZip.loadAsync(await readFile(zipPath));
  const entry = zip.file("manifest.json");
  if (!entry) throw new Error(`manifest.json not found in ${zipPath}`);
  return JSON.parse(await entry.async("string"));
}

function getBuildVersion(manifest) {
  return process.env.BTE_BUILD_VERSION || manifest.version;
}

async function getFirefoxArtifact() {
  const rootManifest = await readManifestFromDir(rootDir);
  const version = getBuildVersion(rootManifest);
  const zipPath = path.join(rootDir, "web-ext-artifacts", `bilibili_to_english-${version}.zip`);
  if (!(await fileExists(zipPath))) {
    throw new Error(`Firefox local-unsigned artifact missing: ${zipPath}. Run npm run firefox:build first.`);
  }
  return { zipPath, manifest: await readManifestFromZip(zipPath) };
}

async function getChromeArtifact() {
  const dir = path.join(rootDir, "web-ext-artifacts", "chrome-local-unsigned");
  if (!(await fileExists(path.join(dir, "manifest.json")))) {
    throw new Error(`Chrome local-unsigned artifact missing: ${dir}. Run npm run chrome:build first.`);
  }
  return { dir, manifest: await readManifestFromDir(dir) };
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function connectRdp(port) {
  let lastError = null;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      return await connectToFirefox(port);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw lastError || new Error(`Could not connect to Firefox RDP on port ${port}`);
}

async function readFirefoxExtensionUuid(userDataDir, geckoId) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const prefs = await readFile(path.join(userDataDir, "prefs.js"), "utf8");
      const match = prefs.match(/user_pref\("extensions\.webextensions\.uuids",\s*"(.*)"\);/);
      if (match) {
        const inner = JSON.parse(`"${match[1]}"`);
        const uuids = JSON.parse(inner);
        if (uuids[geckoId]) return uuids[geckoId];
      }
    } catch (_error) {
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Could not resolve Firefox extension UUID for ${geckoId}`);
}

async function launchChromiumExtension(options) {
  const target = targetName();
  const built = target === "built";
  let extensionDir = rootDir;
  let manifest;
  if (built) {
    const artifact = await getChromeArtifact();
    extensionDir = artifact.dir;
    manifest = artifact.manifest;
  } else {
    manifest = await readManifestFromDir(rootDir);
  }

  const userDataDir = await mkdtemp(path.join(os.tmpdir(), "bte-e2e-chromium-"));
  const headed = process.env.BTE_HEADED === "1" || process.argv.includes("--headed");
  const headless = options.headless ?? !headed;
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless,
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
    ],
  });

  const close = async () => {
    await context.close().catch(() => {});
    await rm(userDataDir, { recursive: true, force: true });
  };

  try {
    const authCookieCount = await applyPrivateCookies(context);
    let [serviceWorker] = context.serviceWorkers();
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent("serviceworker", { timeout: 15000 });
    }
    const extensionId = new URL(serviceWorker.url()).host;
    return {
      context,
      serviceWorker,
      extensionId,
      rootDir,
      extensionDir,
      target,
      browser: "chromium",
      manifest,
      authCookieCount,
      hasAuthCookies: authCookieCount > 0,
      supportsExtensionPages: true,
      url: (file = "") => `chrome-extension://${extensionId}/${String(file).replace(/^\/+/, "")}`,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

async function launchFirefoxExtension(options) {
  const target = targetName();
  const built = target === "built";
  let addonPath = rootDir;
  let manifest;
  if (built) {
    const artifact = await getFirefoxArtifact();
    addonPath = artifact.zipPath;
    manifest = artifact.manifest;
  } else {
    manifest = await readManifestFromDir(rootDir);
  }
  const geckoId = manifest.browser_specific_settings?.gecko?.id;
  if (!geckoId) throw new Error("Firefox manifest is missing browser_specific_settings.gecko.id");
  if (built && geckoId !== LOCAL_UNSIGNED_GECKO_ID) {
    throw new Error(`Built Firefox artifact has unexpected ID: ${geckoId}`);
  }

  const userDataDir = await mkdtemp(path.join(os.tmpdir(), "bte-e2e-firefox-"));
  const headed = process.env.BTE_HEADED === "1" || process.argv.includes("--headed");
  const headless = options.headless ?? !headed;
  const port = await freePort();
  const context = await firefox.launchPersistentContext(userDataDir, {
    headless,
    executablePath: process.env.BTE_FIREFOX_PATH || undefined,
    args: ["-start-debugger-server", String(port)],
    firefoxUserPrefs: {
      "devtools.debugger.remote-enabled": true,
      "devtools.debugger.prompt-connection": false,
      "extensions.autoDisableScopes": 10,
      "xpinstall.signatures.required": false,
      "browser.startup.homepage": "about:blank",
      "datareporting.policy.firstRunURL": "",
      "termsofuse.bypassNotification": true,
    },
  });

  let remote = null;
  const close = async () => {
    try {
      remote?.disconnect();
    } catch (_error) {
    }
    await context.close().catch(() => {});
    await rm(userDataDir, { recursive: true, force: true });
  };

  try {
    const authCookieCount = await applyPrivateCookies(context);
    const client = await connectRdp(port);
    remote = new RemoteFirefox(client);
    const installed = await remote.installTemporaryAddon(addonPath);
    const addonId = installed?.addon?.id;
    if (!addonId) throw new Error("Firefox did not return an installed add-on ID");
    if (addonId !== geckoId) {
      throw new Error(`Firefox installed add-on ID mismatch: expected ${geckoId}, got ${addonId}`);
    }
    const uuid = await readFirefoxExtensionUuid(userDataDir, geckoId);
    return {
      context,
      serviceWorker: null,
      extensionId: addonId,
      uuid,
      rootDir,
      extensionDir: addonPath,
      target,
      browser: "firefox",
      manifest,
      authCookieCount,
      hasAuthCookies: authCookieCount > 0,
      supportsExtensionPages: false,
      url: (file = "") => `moz-extension://${uuid}/${String(file).replace(/^\/+/, "")}`,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function launchExtension(options = {}) {
  if (browserName() === "firefox") return launchFirefoxExtension(options);
  return launchChromiumExtension(options);
}
