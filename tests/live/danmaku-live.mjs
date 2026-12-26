import { chromium } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { applyPrivateCookies } from "../helpers/auth.js";

const rootDir = process.cwd();
const liveUrl = process.env.BTE_LIVE_URL || "https://www.bilibili.com/video/BV1eTkxzQEo7/";
const startAt = Number(process.env.BTE_LIVE_START || 0);
const pass1Target = Number(process.env.BTE_LIVE_TARGET || 300);
const pass1MaxMs = Number(process.env.BTE_LIVE_MAX_MS || 360000);
const pass2Target = Number(process.env.BTE_LIVE_WARM_TARGET || 35);
const skipWarm = process.env.BTE_LIVE_SKIP_WARM === "1";
const headless = process.env.BTE_LIVE_HEADLESS === "1";
const outputPath = process.env.BTE_LIVE_OUTPUT || ".kilo/temp/danmaku-live-report.json";
const cjkPattern = /[\u3400-\u9fff]/;
const placeholderPattern = /^(来了|刚刚)$/;

const report = {
  url: liveUrl,
  startedAt: new Date().toISOString(),
  config: { startAt, pass1Target, pass2Target, skipWarm, headless },
  passes: [],
  deeplRequests: [],
  console: [],
  errors: [],
};
let page = null;
let currentPass = 0;
let requestSeq = 0;

const userDataDir = await mkdtemp(path.join(os.tmpdir(), "bte-live-danmaku-"));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: "chromium",
  headless,
  viewport: { width: 1280, height: 900 },
  args: [
    `--disable-extensions-except=${rootDir}`,
    `--load-extension=${rootDir}`,
    "--mute-audio",
    "--autoplay-policy=no-user-gesture-required",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
  ],
});
await applyPrivateCookies(context);
let [serviceWorker] = context.serviceWorkers();
if (!serviceWorker) serviceWorker = await context.waitForEvent("serviceworker", { timeout: 15000 });

await serviceWorker.evaluate(async () => {
  const current = (await chrome.storage.sync.get("bteSettingsV2")).bteSettingsV2 || {};
  await chrome.storage.local.set({ bteDeepLApiKey: "mock-key:fx" });
  await chrome.storage.sync.set({
    bteSettingsV2: {
      ...current,
      enabled: true,
      targetLanguage: "en",
      enabledServices: ["deepl"],
      serviceOrder: ["deepl"],
      areas: { ...(current.areas || {}), page: false, comments: false, dynamic: false, danmaku: true, captions: false },
      bilingual: { page: "off", comments: "off", dynamic: "off", danmaku: "off", captions: "off" },
      cache: { enabled: true, ttlMs: 7 * 24 * 60 * 60 * 1000, maxEntries: 80000, maxBytes: 10 * 1024 * 1024 },
      learn: { ...(current.learn || {}), glossary: false, properNouns: false, fitText: false, hoverTranslate: false },
      deepl: { apiKey: "", endpointMode: "auto" },
    },
  });
});

let playerRouteHits = 0;
await context.route(/\/x\/player\/(?:wbi\/)?v2\?/, async (route) => {
  playerRouteHits += 1;
  const response = await route.fetch();
  let body = await response.text();
  try {
    const payload = JSON.parse(body);
    if (payload && payload.data && typeof payload.data === "object") {
      if ("last_play_time" in payload.data) payload.data.last_play_time = 0;
      if ("last_play_cid" in payload.data) payload.data.last_play_cid = 0;
      body = JSON.stringify(payload);
    }
  } catch (_error) {}
  await route.fulfill({ status: response.status(), contentType: "application/json", body });
});

await context.addInitScript(() => {
  const mute = () => {
    document.querySelectorAll("video, audio").forEach((el) => {
      el.muted = true;
      el.volume = 0;
    });
  };
  document.addEventListener("play", mute, true);
  document.addEventListener("DOMContentLoaded", mute);

  const state = {
    occurrences: [],
    active: new Map(),
    nextId: 1,
    observer: null,
  };
  const isDmNode = (node) =>
    !!(node && node.nodeType === 1 && typeof node.className === "string" && node.className.includes("bili-danmaku-x-dm"));
  const textOf = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim();
  const videoInfo = () => {
    const video = document.querySelector("video");
    return {
      wall: Date.now(),
      videoTime: video && Number.isFinite(video.currentTime) ? Number(video.currentTime.toFixed(3)) : null,
      duration: video && Number.isFinite(video.duration) ? Number(video.duration.toFixed(3)) : null,
    };
  };
  const hostFor = (el) => {
    if (!isDmNode(el)) return null;
    let host = el;
    const nested = Array.from(el.querySelectorAll('[class*="bili-danmaku-x-dm"]')).filter(isDmNode);
    for (const child of nested) {
      if (host.contains(child) && textOf(child)) host = child;
    }
    return host;
  };
  const closeOccurrence = (occ, reason) => {
    if (!occ || occ.closed) return;
    const info = videoInfo();
    occ.closed = true;
    occ.closedWall = info.wall;
    occ.closedVideo = info.videoTime;
    occ.closeReason = reason;
  };
  const startOccurrence = (host, text) => {
    const info = videoInfo();
    const pre = text.startsWith("Mock: ");
    const occ = {
      id: state.nextId++,
      firstSeenWall: info.wall,
      firstSeenVideo: info.videoTime,
      initialText: text,
      lastText: text,
      sourceText: pre ? text.slice(6) : text,
      preTranslated: pre,
      translatedWall: pre ? info.wall : null,
      translatedVideo: pre ? info.videoTime : null,
      translatedText: pre ? text : null,
      closed: false,
      closedWall: null,
      closedVideo: null,
      closeReason: null,
    };
    state.active.set(host, occ);
    state.occurrences.push(occ);
    return occ;
  };
  const handleText = (host, text) => {
    if (!host || !text) return;
    const current = state.active.get(host);
    if (!current) {
      startOccurrence(host, text);
      return;
    }
    if (text === current.lastText) return;
    const previous = current.lastText;
    if (text.startsWith("Mock: ")) {
      if (!previous.startsWith("Mock: ")) {
        current.lastText = text;
        current.translatedWall = Date.now();
        current.translatedVideo = videoInfo().videoTime;
        current.translatedText = text;
        current.sourceText = previous;
        return;
      }
      closeOccurrence(current, "reused");
      startOccurrence(host, text);
      return;
    }
    closeOccurrence(current, "overwritten");
    startOccurrence(host, text);
  };
  const scanElement = (el) => {
    const host = hostFor(el);
    if (host) handleText(host, textOf(host));
  };
  const scanSubtree = (root) => {
    if (!root) return;
    if (root.nodeType === 1) {
      scanElement(root);
      if (root.querySelectorAll) root.querySelectorAll('[class*="bili-danmaku-x-dm"]').forEach(scanElement);
    }
  };
  const markRemoved = (root) => {
    if (!root || !state.active.size) return;
    for (const [host, occ] of state.active) {
      if (root === host || (root.contains && root.contains(host)) || (host.contains && host.contains(root))) {
        closeOccurrence(occ, "removed");
        state.active.delete(host);
      }
    }
  };
  const startObserver = () => {
    if (state.observer || !document.documentElement) return;
    scanSubtree(document.body || document.documentElement);
    state.observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach(scanSubtree);
          mutation.removedNodes.forEach(markRemoved);
          if (mutation.target && mutation.target.nodeType === 1) {
            scanElement(mutation.target);
            const closest = mutation.target.closest?.('[class*="bili-danmaku-x-dm"]');
            if (closest) scanElement(closest);
          }
        } else if (mutation.type === "characterData") {
          const parent = mutation.target.parentElement;
          if (parent) {
            const el = parent.closest?.('[class*="bili-danmaku-x-dm"]');
            if (el) scanElement(el);
          }
        }
      }
    });
    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
  window.__bteDanmaku = {
    snapshot() {
      const video = document.querySelector("video");
      return {
        currentVideoTime: video && Number.isFinite(video.currentTime) ? Number(video.currentTime.toFixed(3)) : null,
        duration: video && Number.isFinite(video.duration) ? Number(video.duration.toFixed(3)) : null,
        focused: document.hasFocus(),
        records: state.occurrences.map((occ) => ({ ...occ })),
      };
    },
  };
});

await context.route(/https:\/\/api(?:-free)?\.deepl\.com\/v2\/translate/, async (route) => {
  const id = ++requestSeq;
  const body = new URLSearchParams(route.request().postData() || "");
  const texts = body.getAll("text");
  const wallStart = Date.now();
  let videoStart = null;
  try {
    videoStart = await page.evaluate(() => window.__bteDanmaku?.snapshot?.().currentVideoTime ?? null);
  } catch (_error) {}
  const latencyMs = Math.round(280 + texts.length * 9 + ((id * 97) % 180));
  await new Promise((resolve) => setTimeout(resolve, latencyMs));
  const wallEnd = Date.now();
  let videoEnd = null;
  try {
    videoEnd = await page.evaluate(() => window.__bteDanmaku?.snapshot?.().currentVideoTime ?? null);
  } catch (_error) {}
  report.deeplRequests.push({
    id,
    pass: currentPass,
    wallStart,
    wallEnd,
    latencyMs: wallEnd - wallStart,
    videoStart,
    videoEnd,
    texts,
    batchSize: texts.length,
  });
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ translations: texts.map((text) => ({ text: `Mock: ${text}` })) }),
  });
});

async function focusPage() {
  try {
    await page.bringToFront();
  } catch (_error) {}
  try {
    await page.evaluate(() => window.focus());
  } catch (_error) {}
  try {
    await page.waitForFunction(() => document.hasFocus(), { timeout: 3000 });
  } catch (_error) {}
}

async function openVideoPage() {
  page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      const text = message.text();
      if (!/Permissions policy violation|Vue warn/.test(text)) {
        report.console.push({ type: message.type(), text: text.slice(0, 300) });
      }
    }
  });
  page.on("pageerror", (error) => report.errors.push(String(error).slice(0, 300)));
  await page.goto(liveUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("video", { timeout: 30000 });
  await page.waitForFunction(
    () => {
      const video = document.querySelector("video");
      return !!video && video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0;
    },
    { timeout: 30000 }
  );
  await page.waitForTimeout(4500);
  await focusPage();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const time = await page.evaluate(() => {
      const video = document.querySelector("video");
      if (!video) return 0;
      if (video.currentTime > 1) {
        video.pause();
        video.currentTime = 0;
      }
      return video.currentTime;
    });
    if (time <= 1) break;
    await page.waitForTimeout(400);
  }
  if (startAt > 0) {
    await page.evaluate(async (target) => {
      const video = document.querySelector("video");
      if (!video) return;
      video.pause();
      video.currentTime = target;
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener("seeked", finish);
          resolve();
        };
        video.addEventListener("seeked", finish);
        setTimeout(finish, 1500);
      });
    }, startAt);
    await page.waitForTimeout(300);
  }
  report.initialVideoTime = await page.evaluate(() => document.querySelector("video")?.currentTime ?? null);
  report.initialTitle = await page.title();
}

async function startPlayback() {
  await focusPage();
  await page.evaluate(async () => {
    const videos = Array.from(document.querySelectorAll("video"));
    for (const video of videos) {
      video.muted = true;
      video.volume = 0;
      if (video.paused) {
        try {
          await video.play();
        } catch (_error) {}
      }
    }
  });
  try {
    await page.waitForFunction(
      () => {
        const video = document.querySelector("video");
        return !!video && !video.paused && video.currentTime > 0.2;
      },
      { timeout: 30000 }
    );
  } catch (_error) {
    try {
      await page.locator(".bpx-player-video-wrap").click({ timeout: 3000 });
      await page.waitForFunction(
        () => {
          const video = document.querySelector("video");
          return !!video && !video.paused && video.currentTime > 0.2;
        },
        { timeout: 15000 }
      );
    } catch (error) {
      report.errors.push(`playback did not start: ${error?.message || error}`);
    }
  }
  const startedTime = await page.evaluate(() => document.querySelector("video")?.currentTime ?? null);
  report.passStarts = report.passStarts || [];
  report.passStarts.push({ pass: currentPass, time: startedTime, focused: await page.evaluate(() => document.hasFocus()) });
  if (startAt === 0 && startedTime !== null && startedTime > 5) {
    await page.evaluate(async () => {
      const video = document.querySelector("video");
      if (video) {
        video.pause();
        video.currentTime = 0;
        await video.play();
      }
    });
  }
}

async function playUntil(targetVideoTime, maxWallMs) {
  const started = Date.now();
  let lastLog = 0;
  let lastTime = 0;
  while (Date.now() - started < maxWallMs) {
    let info;
    try {
      info = await page.evaluate(() => {
        const video = document.querySelector("video");
        const tele = window.__bteDanmaku?.snapshot?.();
        return {
          time: video ? video.currentTime : null,
          paused: video ? video.paused : null,
          duration: video ? video.duration : null,
          focused: document.hasFocus(),
          records: tele?.records.length ?? 0,
          url: location.href,
        };
      });
    } catch (_error) {
      break;
    }
    if (info.time === null) break;
    if (info.time < lastTime - 5) {
      report.errors.push(`Video time jumped backwards at ${info.time}; likely next chapter, stopping`);
      break;
    }
    lastTime = info.time;
    if (!info.focused) await focusPage();
    if (info.time >= targetVideoTime) {
      await page.evaluate(() => {
        const video = document.querySelector("video");
        if (video && !video.paused) video.pause();
      });
      return info;
    }
    if (info.paused) {
      await focusPage();
      await page.evaluate(async () => {
        const video = document.querySelector("video");
        if (video) {
          video.muted = true;
          video.volume = 0;
          try {
            await video.play();
          } catch (_error) {}
        }
      });
    }
    if (lastLog === 0 || Date.now() - lastLog > 30000) {
      lastLog = Date.now();
      console.log(
        `[pass ${currentPass}] t=${info.time.toFixed(1)}/${info.duration.toFixed(1)} focused=${info.focused} deepl=${report.deeplRequests.length} records=${info.records}`
      );
    }
    await page.waitForTimeout(750);
  }
  await page.evaluate(() => {
    const video = document.querySelector("video");
    if (video && !video.paused) video.pause();
  });
  return null;
}

function latencySummary(records) {
  const real = records.filter(
    (record) =>
      cjkPattern.test(record.sourceText || "") &&
      !/^\+1 /.test(record.sourceText || "") &&
      !(placeholderPattern.test(record.sourceText || "") && record.closedWall && record.closedWall - record.firstSeenWall < 50)
  );
  const translated = real.filter((record) => record.translatedWall != null);
  const latencies = translated.map((record) => record.translatedWall - record.firstSeenWall).sort((a, b) => a - b);
  const pct = (value) => (latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * value))] : null);
  return {
    logicalLines: real.length,
    translated: translated.length,
    untranslated: real.length - translated.length,
    p50: pct(0.5),
    p90: pct(0.9),
    p99: pct(0.99),
    max: latencies[latencies.length - 1] ?? null,
    under100ms: latencies.filter((value) => value < 100).length,
    over1s: real.filter((record) => record.translatedWall != null && record.translatedWall - record.firstSeenWall >= 1000).length,
    slowest: translated
      .slice()
      .sort((a, b) => b.translatedWall - b.firstSeenWall - (a.translatedWall - a.firstSeenWall))
      .slice(0, 10)
      .map((record) => ({
        source: record.sourceText,
        latencyMs: record.translatedWall - record.firstSeenWall,
        firstVideo: record.firstSeenVideo,
        translatedVideo: record.translatedVideo,
      })),
  };
}

async function snapshotAndSummarize(name) {
  const snapshot = await page.evaluate(() => window.__bteDanmaku?.snapshot?.() || { records: [] });
  const summary = latencySummary(snapshot.records);
  report.passes.push({
    name,
    stoppedAt: new Date().toISOString(),
    url: page.url(),
    summary,
    snapshot,
  });
  return { snapshot, summary };
}

try {
  await openVideoPage();
  currentPass = 1;
  await startPlayback();
  await playUntil(pass1Target, pass1MaxMs);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: ".kilo/temp/danmaku-live-mid.png" });
  const pass1 = await snapshotAndSummarize("pass1-cold");
  console.log("Pass 1", JSON.stringify(pass1.summary));

  if (!skipWarm) {
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
    await page.waitForTimeout(1500);
    await page.close();
    await openVideoPage();
    currentPass = 2;
    await startPlayback();
    await playUntil(pass2Target, 90000);
    await page.waitForTimeout(1500);
    const pass2 = await snapshotAndSummarize("pass2-warm");
    const pass1Sources = new Set(
      pass1.snapshot.records.filter((record) => cjkPattern.test(record.sourceText || "")).map((record) => record.sourceText)
    );
    const cached = pass2.snapshot.records.filter(
      (record) => pass1Sources.has(record.sourceText) && record.translatedWall != null
    );
    const cachedLatencies = cached
      .map((record) => record.translatedWall - record.firstSeenWall)
      .sort((a, b) => a - b);
    const cachedSummary = {
      count: cached.length,
      p50: cachedLatencies[Math.floor(cachedLatencies.length * 0.5)] ?? null,
      p90: cachedLatencies[Math.floor(cachedLatencies.length * 0.9)] ?? null,
      max: cachedLatencies[cachedLatencies.length - 1] ?? null,
      over1s: cached.filter((record) => record.translatedWall - record.firstSeenWall >= 1000).length,
    };
    report.warmCache = cachedSummary;
    console.log("Pass 2", JSON.stringify({ ...pass2.summary, cached: cachedSummary }));
    await page.screenshot({ path: ".kilo/temp/danmaku-live-end.png" });
  }
  const pass1Requests = report.deeplRequests.filter((request) => request.pass === 1);
  const pass2Requests = report.deeplRequests.filter((request) => request.pass === 2);
  for (const [name, requests] of [
    ["pass1", pass1Requests],
    ["pass2", pass2Requests],
  ]) {
    if (!requests.length) continue;
    const latencies = requests.map((request) => request.latencyMs).sort((a, b) => a - b);
    const batches = requests.map((request) => request.batchSize).sort((a, b) => a - b);
    console.log(
      `${name} DeepL requests=${requests.length} texts=${requests.reduce((sum, request) => sum + request.batchSize, 0)} batch(median/max)=${batches[Math.floor(batches.length / 2)]}/${batches[batches.length - 1]} latency(p50/max)=${latencies[Math.floor(latencies.length / 2)]}/${latencies[latencies.length - 1]}`
    );
  }
  report.storage = await serviceWorker.evaluate(async () => {
    const local = await chrome.storage.local.get(null);
    const keys = Object.keys(local);
    return {
      cacheKeys: keys.filter((key) => key === "bteCacheV3" || key.startsWith("bteCacheV3:")),
      cacheSize: JSON.stringify(local).length,
    };
  });
} catch (error) {
  report.errors.push(`FATAL: ${error?.stack || error}`);
  console.error("FATAL", error);
} finally {
  report.finishedAt = new Date().toISOString();
  report.playerRouteHits = playerRouteHits;
  await writeFile(outputPath, JSON.stringify(report, null, 2));
  console.log(`Report written to ${outputPath}`);
  try {
    await context.close();
  } catch (_error) {}
}
