import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const throttleSource = readFileSync(resolve(process.cwd(), "translation/engines/throttle.js"), "utf8");
const engineFiles = [
  "google.js",
  "deepl.js",
  "microsoft.js",
  "azure.js",
  "baidu.js",
  "youdao.js",
  "papago.js",
  "yandex.js",
];
const engineSources = Object.fromEntries(
  engineFiles.map((file) => [
    file.replace(".js", ""),
    readFileSync(resolve(process.cwd(), "translation/engines", file), "utf8"),
  ])
);

let previousChrome;
let previousFetch;
let requests;
let scheduleCalls;

function loadEngines(handler) {
  window.BTE = {};
  new Function("window", throttleSource)(window);
  window.BTE.isExtensionAlive = () => true;
  scheduleCalls = 0;
  window.BTE.RateGovernor.schedule = (_engine, task) => {
    scheduleCalls += 1;
    return Promise.resolve().then(task);
  };
  for (const source of Object.values(engineSources)) {
    new Function("window", source)(window);
  }
  requests = [];
  const chrome = {
    runtime: {
      id: "ext-id",
      lastError: null,
      sendMessage(message, callback) {
        requests.push(message);
        callback(handler(message));
      },
    },
  };
  globalThis.chrome = chrome;
  return window.BTE;
}

beforeEach(() => {
  previousChrome = globalThis.chrome;
  previousFetch = globalThis.fetch;
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  }
  globalThis.fetch = vi.fn().mockRejectedValue(new Error("CORS blocked"));
});

afterEach(() => {
  if (previousChrome === undefined) delete globalThis.chrome;
  else globalThis.chrome = previousChrome;
  if (previousFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = previousFetch;
  delete window.BTE;
});

describe("translation engine adapters", () => {
  it("Google batches texts with the split token and parses the response", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([[["Hello\n<<<BTE_SPLIT_TOKEN>>>\nWorld"]]]),
    })).GoogleEngine)();

    const result = await engine.translate(["你好", "世界"], {
      targetLanguage: "en",
      sourceLanguage: "auto",
    });
    expect(result).toEqual(["Hello", "World"]);
    expect(requests).toHaveLength(1);
    expect(requests[0].payload).toMatchObject({
      method: "GET",
      credentials: "omit",
    });
    expect(requests[0].payload.url).toContain("translate.googleapis.com/translate_a/single");
    expect(decodeURIComponent(requests[0].payload.url)).toContain("<<<BTE_SPLIT_TOKEN>>>");
  });

  it("Google uses POST for oversized single-line requests", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([[["Hello"]]]),
    })).GoogleEngine)();
    const result = await engine.translate(["你".repeat(1000)], { targetLanguage: "en" });
    expect(result).toEqual(["Hello"]);
    expect(requests[0].payload.method).toBe("POST");
    expect(requests[0].payload.body).toContain("q=");
  });

  it("DeepL selects the free endpoint for :fx keys and sends auth/form data", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ translations: [{ text: "Hello" }] }),
    })).DeepLEngine)();

    const result = await engine.translate(["你好"], {
      deeplApiKey: "key:fx",
      endpointMode: "auto",
      targetLanguage: "en",
      sourceLanguage: "zh-CN",
    });
    expect(result).toEqual(["Hello"]);
    const request = requests[0].payload;
    expect(request.url).toBe("https://api-free.deepl.com/v2/translate");
    expect(request.method).toBe("POST");
    expect(request.headers.Authorization).toBe("DeepL-Auth-Key key:fx");
    const body = new URLSearchParams(request.body);
    expect(body.get("target_lang")).toBe("EN");
    expect(body.get("source_lang")).toBe("ZH");
    expect(body.get("text")).toBe("你好");

    const missing = await engine.translate(["你好"], { deeplApiKey: "" });
    expect(missing).toEqual([null]);
    expect(engine.lastError).toBe("missing-key");
  });

  it("Azure sends a v3 request with API key/region and parses translations", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([{ translations: [{ text: "Hello" }] }]),
    })).AzureEngine)();

    const result = await engine.translate(["你好"], {
      azureApiKey: "key",
      azureRegion: "eastus",
      targetLanguage: "en",
      sourceLanguage: "zh-CN",
    });
    expect(result).toEqual(["Hello"]);
    const request = requests[0].payload;
    expect(request.url).toContain("api.cognitive.microsofttranslator.com/translate");
    expect(request.url).toContain("api-version=3.0");
    expect(request.url).toContain("from=zh-Hans");
    expect(request.headers["Ocp-Apim-Subscription-Key"]).toBe("key");
    expect(request.headers["Ocp-Apim-Subscription-Region"]).toBe("eastus");
    expect(JSON.parse(request.body)).toEqual([{ text: "你好" }]);
  });

  it("Baidu signs the form request and parses trans_result", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ trans_result: [{ src: "你好", dst: "Hello" }] }),
    })).BaiduEngine)();

    const result = await engine.translate(["你好"], {
      baiduAppid: "appid",
      baiduSecret: "secret",
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["Hello"]);
    const body = new URLSearchParams(requests[0].payload.body);
    expect(requests[0].payload.url).toBe("https://fanyi-api.baidu.com/api/trans/vip/translate");
    expect(body.get("appid")).toBe("appid");
    expect(body.get("from")).toBe("zh");
    expect(body.get("to")).toBe("en");
    expect(body.get("sign")).toMatch(/^[0-9a-f]{32}$/);
  });

  it("Yandex sends the expected query/body and parses text[]", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ code: 200, text: ["Hello"] }),
    })).YandexEngine)();

    const result = await engine.translate(["你好"], {
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["Hello"]);
    const request = requests[0].payload;
    expect(request.url).toContain("translate.yandex.net/api/v1/tr.json/translate");
    expect(request.url).toContain("lang=zh-en");
    expect(request.method).toBe("POST");
    expect(new URLSearchParams(request.body).get("text")).toBe("你好");
  });

  it("Papago sends API key headers and parses message.result.translatedText", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ message: { result: { translatedText: "Hello" } } }),
    })).PapagoEngine)();

    const result = await engine.translate(["你好"], {
      papagoClientId: "client-id",
      papagoClientSecret: "client-secret",
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["Hello"]);
    const request = requests[0].payload;
    expect(request.url).toBe("https://naveropenapi.apigw.ntruss.com/nmt/v1/translation");
    expect(request.headers["X-NCP-APIGW-API-KEY-ID"]).toBe("client-id");
    expect(request.headers["X-NCP-APIGW-API-KEY"]).toBe("client-secret");
    const body = new URLSearchParams(request.body);
    expect(body.get("source")).toBe("zh-CN");
    expect(body.get("target")).toBe("en");
  });

  it("Youdao signs v3 requests and parses translation[]", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ errorCode: "0", translation: ["Hello"] }),
    })).YoudaoEngine)();

    const result = await engine.translate(["你好"], {
      youdaoAppKey: "app-key",
      youdaoAppSecret: "app-secret",
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["Hello"]);
    const request = requests[0].payload;
    expect(request.url).toBe("https://openapi.youdao.com/api");
    expect(request.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const body = new URLSearchParams(request.body);
    expect(body.get("signType")).toBe("v3");
    expect(body.get("from")).toBe("zh-CHS");
    expect(body.get("to")).toBe("en");
    expect(body.get("sign")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("engine scheduling, batching, and rate-limit feedback", () => {
  it("Google schedules every recursive split request", async () => {
    let call = 0;
    const engine = new (loadEngines((message) => {
      call += 1;
      const q = decodeURIComponent((message.payload.url.match(/[?&]q=([^&]*)/) || [])[1] || message.payload.body || "");
      if (call === 1) {
        return { ok: true, status: 200, text: JSON.stringify([[["mangled output"]]]) };
      }
      if (q.includes("你好")) return { ok: true, status: 200, text: JSON.stringify([[["Hello"]]]) };
      return { ok: true, status: 200, text: JSON.stringify([[["World"]]]) };
    }).GoogleEngine)();
    const result = await engine.translate(["你好", "世界"], { targetLanguage: "en", sourceLanguage: "auto" });
    expect(result).toEqual(["Hello", "World"]);
    expect(requests).toHaveLength(3);
    expect(scheduleCalls).toBe(3);
  });

  it("DeepL batches by encoded form bytes and applies 429/456 feedback", async () => {
    const engine = new (loadEngines((message) => {
      if (state.status === 429) {
        return { ok: false, status: 429, retryAfter: "2", text: JSON.stringify({ message: "Too many requests" }) };
      }
      return { ok: false, status: 456, text: JSON.stringify({ message: "Quota exceeded" }) };
    }).DeepLEngine)();
    const state = { status: 429 };
    const groups = engine.buildGroups([
      "你".repeat(4000),
      "你".repeat(4000),
      "你".repeat(4000),
      "你".repeat(4000),
    ]);
    expect(groups.length).toBeGreaterThan(1);
    for (const group of groups) {
      const bytes = group.reduce((sum, text) => sum + engine.measureBatchUnit(text), 0);
      expect(bytes).toBeLessThanOrEqual(engine.batchLimits().maxChars);
    }
    const before = Date.now();
    await expect(
      engine.translate(["你好"], { deeplApiKey: "key:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 429 });
    expect(engine.consecutiveFailures).toBeGreaterThan(0);
    expect(engine.minIntervalMs).toBeGreaterThan(engine.baseIntervalMs);
    expect(engine.retryAfterUntil).toBeGreaterThanOrEqual(before + 1900);

    state.status = 456;
    await expect(
      engine.translate(["你好"], { deeplApiKey: "key:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 456, reason: "quota-exceeded" });
    expect(engine.quotaCooldownUntil).toBeGreaterThan(Date.now());
    const count = requests.length;
    await expect(
      engine.translate(["你好"], { deeplApiKey: "key:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 456, reason: "quota-exceeded" });
    expect(requests).toHaveLength(count);
  });

  it("Azure supports optional region/Chinese target mapping and never falls back to web", async () => {
    const engine = new (loadEngines(() => ({
      ok: false,
      status: 429,
      retryAfter: "1",
      text: JSON.stringify({ error: { message: "Too many" } }),
    })).AzureEngine)();
    await expect(
      engine.translate(["你好"], {
        azureApiKey: "key",
        targetLanguage: "zh-TW",
        sourceLanguage: "auto",
      })
    ).rejects.toMatchObject({ status: 429, reason: "rate-limited" });
    expect(requests).toHaveLength(1);
    const request = requests[0].payload;
    expect(request.url).toContain("to=zh-Hant");
    expect(request.url).not.toContain("from=");
    expect(request.headers["Ocp-Apim-Subscription-Key"]).toBe("key");
    expect(request.headers["Ocp-Apim-Subscription-Region"]).toBeUndefined();
    expect(JSON.parse(request.body)).toEqual([{ text: "你好" }]);
    expect(requests.every((item) => item.payload.url.includes("api.cognitive.microsofttranslator.com"))).toBe(true);
    expect(engine.minIntervalMs).toBeGreaterThan(engine.baseIntervalMs);
    expect(engine.retryAfterUntil).toBeGreaterThan(Date.now() - 10);
    expect(scheduleCalls).toBe(requests.length);
  });

  it("Azure batches up to its documented limits with safety margin", () => {
    const engine = new (loadEngines(() => ({ ok: true, status: 200, text: "[]" })).AzureEngine)();
    const groups = engine.buildGroups(new Array(1001).fill("x"));
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveLength(1000);
    expect(engine.batchLimits()).toEqual({ maxItems: 1000, maxChars: 45000 });
    const large = engine.buildGroups(["x".repeat(30000), "x".repeat(20000)]);
    expect(large).toHaveLength(2);
  });

  it("Microsoft Web schedules auth and translation requests and ignores legacy Azure options", async () => {
    const engine = new (loadEngines((message) => {
      if (message.payload.url === "https://www.bing.com/translator") {
        return {
          ok: true,
          status: 200,
          text: 'IG:"ABC123" params_AbusePreventionHelper = [123,"token"] data-iid="translator.1"',
        };
      }
      return {
        ok: true,
        status: 200,
        text: JSON.stringify([{ translations: [{ text: "Hello" }] }]),
      };
    }).MicrosoftEngine)();
    const result = await engine.translate(["你好"], {
      microsoftApiKey: "legacy-key",
      microsoftRegion: "eastus",
      microsoftUseAzure: true,
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["Hello"]);
    expect(requests).toHaveLength(2);
    expect(scheduleCalls).toBe(2);
    expect(requests[0].payload.url).toBe("https://www.bing.com/translator");
    expect(requests[1].payload.url).toContain("www.bing.com/ttranslatev3");
    expect(requests.every((item) => !item.payload.url.includes("api.cognitive.microsofttranslator.com"))).toBe(true);
  });

  it("keeps Bing throttling isolated from Edge fallback and retries Bing with a half-open probe", async () => {
    const state = { bingStatus: 429 };
    const api = loadEngines((message) => {
      const url = message.payload.url;
      if (url === "https://www.bing.com/translator") {
        return {
          ok: true,
          status: 200,
          text: 'IG:"ABC123" params_AbusePreventionHelper = [123,"token"] data-iid="translator.1"',
        };
      }
      if (/www\.bing\.com\/ttranslatev3/.test(url)) {
        if (state.bingStatus === 429) {
          return { ok: false, status: 429, retryAfter: "1", text: "{}" };
        }
        return {
          ok: true,
          status: 200,
          text: JSON.stringify([{ translations: [{ text: "BingHello" }] }]),
        };
      }
      if (url === "https://edge.microsoft.com/translate/auth") {
        return { ok: true, status: 200, text: "edge-token" };
      }
      if (url.includes("api.cognitive.microsofttranslator.com/translate")) {
        return {
          ok: true,
          status: 200,
          text: JSON.stringify([{ translations: [{ text: "EdgeHello" }] }]),
        };
      }
      return { ok: false, status: 500, text: "" };
    });
    const engine = new api.MicrosoftEngine();
    engine.bingThrottleBaseMs = 10000;
    engine.bingThrottleMaxMs = 60000;
    const options = { targetLanguage: "en", sourceLanguage: "zh", priority: 1 };
    const bingPosts = () => requests.filter((item) => /ttranslatev3/.test(item.payload.url)).length;

    expect(await engine.translate(["你好"], options)).toEqual(["EdgeHello"]);
    expect(bingPosts()).toBe(1);
    expect(engine.bingThrottleStreak).toBe(1);
    expect(engine.bingCooldownUntil).toBeGreaterThan(Date.now() + 9000);
    expect(engine.consecutiveFailures).toBe(0);

    expect(await engine.translate(["你好"], options)).toEqual(["EdgeHello"]);
    expect(bingPosts()).toBe(1);
    expect(engine.bingThrottleStreak).toBe(1);

    state.bingStatus = 200;
    engine.bingCooldownUntil = Date.now() - 1;
    expect(await engine.translate(["你好"], options)).toEqual(["BingHello"]);
    expect(bingPosts()).toBe(2);
    expect(engine.bingThrottleStreak).toBe(0);
    expect(engine.bingCooldownUntil).toBe(0);

    state.bingStatus = 429;
    engine.bingCooldownUntil = Date.now() - 1;
    expect(await engine.translate(["你好"], options)).toEqual(["EdgeHello"]);
    expect(engine.bingThrottleStreak).toBe(1);
    const firstCooldown = engine.bingCooldownUntil - Date.now();
    engine.bingCooldownUntil = Date.now() - 1;
    expect(await engine.translate(["你好"], options)).toEqual(["EdgeHello"]);
    expect(engine.bingThrottleStreak).toBe(2);
    expect(engine.bingCooldownUntil - Date.now()).toBeGreaterThan(firstCooldown);
    expect(scheduleCalls).toBe(requests.length);
  });

  it("Yandex schedules UCID retry as a second request and cools down only transient failures", async () => {
    let call = 0;
    const retryEngine = new (loadEngines(() => {
      call += 1;
      if (call === 1) return { ok: false, status: 403, text: JSON.stringify({ code: 401 }) };
      return { ok: true, status: 200, text: JSON.stringify({ code: 200, text: ["Hello"] }) };
    }).YandexEngine)();
    const result = await retryEngine.translate(["你好"], { targetLanguage: "en", sourceLanguage: "zh" });
    expect(result).toEqual(["Hello"]);
    expect(requests).toHaveLength(2);
    expect(scheduleCalls).toBe(2);
    expect(retryEngine.cooldownUntil).toBe(0);

    const failureEngine = new (loadEngines(() => ({
      ok: false,
      status: 400,
      text: JSON.stringify({ code: 400 }),
    })).YandexEngine)();
    await expect(
      failureEngine.translate(["你好"], { targetLanguage: "en", sourceLanguage: "zh" })
    ).rejects.toBeTruthy();
    expect(failureEngine.cooldownUntil).toBe(0);
  });

  it("Baidu applies plan-specific rate and batching profiles and separates quota errors", async () => {
    const engine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ trans_result: [{ src: "你好", dst: "Hello" }] }),
    })).BaiduEngine)();
    expect(engine.batchLimits({ baiduPlan: "standard" })).toEqual({ maxItems: 20, maxChars: 1000 });
    expect(engine.batchLimits({ baiduPlan: "advanced" })).toEqual({ maxItems: 20, maxChars: 6000 });
    expect(engine.batchLimits({ baiduPlan: "enterprise" })).toEqual({ maxItems: 20, maxChars: 6000 });
    await engine.translate(["你好"], {
      baiduAppid: "appid",
      baiduSecret: "secret",
      baiduPlan: "advanced",
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(engine.activePlan).toBe("advanced");
    expect(engine.baseIntervalMs).toBe(120);
    expect(engine.baseMaxConcurrent).toBe(3);
    expect(engine.groupConcurrency).toBe(2);
    engine.applyProfile("enterprise");
    expect(engine.baseMaxConcurrent).toBe(5);
    expect(engine.groupConcurrency).toBe(4);
    expect(engine.batchLimits()).toEqual({ maxItems: 20, maxChars: 6000 });

    const quotaEngine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ error_code: "54004", error_msg: "Balance insufficient" }),
    })).BaiduEngine)();
    await expect(
      quotaEngine.translate(["你好"], {
        baiduAppid: "appid",
        baiduSecret: "secret",
        baiduPlan: "standard",
        targetLanguage: "en",
        sourceLanguage: "zh",
      })
    ).rejects.toMatchObject({ reason: "quota-exceeded" });
    expect(quotaEngine.consecutiveFailures).toBe(0);
  });

  it("Youdao and Papago surface rate-limit feedback with Retry-After", async () => {
    const youdao = new (loadEngines(() => ({
      ok: false,
      status: 429,
      retryAfter: "1",
      text: JSON.stringify({ errorCode: "411" }),
    })).YoudaoEngine)();
    await expect(
      youdao.translate(["你好"], {
        youdaoAppKey: "key",
        youdaoAppSecret: "secret",
        targetLanguage: "en",
        sourceLanguage: "zh",
      })
    ).rejects.toMatchObject({ status: 429, reason: "rate-limited" });
    expect(youdao.consecutiveFailures).toBeGreaterThan(0);
    expect(youdao.retryAfterUntil).toBeGreaterThan(Date.now() - 10);

    const papago = new (loadEngines(() => ({
      ok: false,
      status: 429,
      retryAfter: "1",
      text: JSON.stringify({ error: { errorCode: "429" } }),
    })).PapagoEngine)();
    await expect(
      papago.translate(["你好"], {
        papagoClientId: "id",
        papagoClientSecret: "secret",
        targetLanguage: "en",
        sourceLanguage: "zh",
      })
    ).rejects.toMatchObject({ status: 429, reason: "rate-limited" });
    expect(papago.consecutiveFailures).toBeGreaterThan(0);
    expect(papago.retryAfterUntil).toBeGreaterThan(Date.now() - 10);
  });

  it("rejects short row-aligned responses and flags unresolved Baidu rows", async () => {
    const deepl = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ translations: [{ text: "One" }] }),
    })).DeepLEngine)();
    await expect(
      deepl.translate(["一", "二"], { deeplApiKey: "key:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 502, reason: "malformed-response" });

    const azure = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([{ translations: [{ text: "One" }] }]),
    })).AzureEngine)();
    await expect(
      azure.translate(["一", "二"], { azureApiKey: "key", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 502, reason: "malformed-response" });

    const yandex = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ code: 200, text: ["One"] }),
    })).YandexEngine)();
    await expect(
      yandex.translate(["一", "二"], { targetLanguage: "en", sourceLanguage: "zh" })
    ).rejects.toMatchObject({ status: 502, reason: "malformed-response" });

    const baidu = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify({ trans_result: [{ src: "你好", dst: "Hello" }] }),
    })).BaiduEngine)();
    const result = await baidu.translate(["你好", "世界"], {
      baiduAppid: "appid",
      baiduSecret: "secret",
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(Array.from(result)).toEqual(["Hello", null]);
    expect(result.partialFailure).toBe(true);
  });

  it("DeepL splits oversized batches on 413 and preserves order", async () => {
    const engine = new (loadEngines((message) => {
      const body = new URLSearchParams(message.payload.body);
      const texts = body.getAll("text");
      if (texts.length > 1) {
        return {
          ok: false,
          status: 413,
          text: JSON.stringify({ message: "Request size limit exceeded" }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: JSON.stringify({ translations: [{ text: `T:${texts[0]}` }] }),
      };
    }).DeepLEngine)();
    const result = await engine.translate(["一", "二"], {
      deeplApiKey: "key:fx",
      targetLanguage: "en",
    });
    expect(result).toEqual(["T:一", "T:二"]);
    expect(requests).toHaveLength(3);
    expect(scheduleCalls).toBe(3);
  });

  it("Google skips separator joins when source text contains the split token", async () => {
    const engine = new (loadEngines((message) => {
      const q = decodeURIComponent((message.payload.url.match(/[?&]q=([^&]*)/) || [])[1] || "");
      return { ok: true, status: 200, text: JSON.stringify([[["T:" + q]]]) };
    }).GoogleEngine)();
    const result = await engine.translate(["<<<BTE_SPLIT_TOKEN>>>甲", "乙"], {
      targetLanguage: "en",
      sourceLanguage: "auto",
    });
    expect(result).toEqual(["T:<<<BTE_SPLIT_TOKEN>>>甲", "T:乙"]);
    expect(requests).toHaveLength(2);
  });

  it("Microsoft Edge validates rows and shrinks oversized requests", async () => {
    const engine = new (loadEngines((message) => {
      const body = JSON.parse(message.payload.body);
      if (body.length > 1) {
        return {
          ok: false,
          status: 413,
          statusText: "Payload Too Large",
          text: JSON.stringify({ error: { message: "The request is too large." } }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: JSON.stringify([{ translations: [{ text: `E:${body[0].text}` }] }]),
      };
    }).MicrosoftEngine)();
    engine.ensureToken = async () => "token";
    const result = await engine.translateWithEdgeToken(["一", "二"], {
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(result).toEqual(["E:一", "E:二"]);
    expect(requests).toHaveLength(3);

    const shortEngine = new (loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([{ translations: [{ text: "One" }] }]),
    })).MicrosoftEngine)();
    shortEngine.ensureToken = async () => "token";
    await expect(
      shortEngine.translateWithEdgeToken(["一", "二"], { targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 502, reason: "malformed-response" });
  });

  it("Microsoft Bing avoids separator collisions and recovers through single-item fallback", async () => {
    const handler = (message) => {
      if (message.payload.url === "https://www.bing.com/translator") {
        return {
          ok: true,
          status: 200,
          text: 'IG:"ABC123" params_AbusePreventionHelper = [123,"token"] data-iid="translator.1"',
        };
      }
      const q = new URLSearchParams(message.payload.body).get("text") || "";
      if (q.includes("\n@@@\n")) {
        return {
          ok: true,
          status: 200,
          text: JSON.stringify([{ translations: [{ text: "mangled" }] }]),
        };
      }
      return {
        ok: true,
        status: 200,
        text: JSON.stringify([{ translations: [{ text: `T:${q}` }] }]),
      };
    };
    const collisionEngine = new (loadEngines(handler).MicrosoftEngine)();
    const collision = await collisionEngine.translate(["甲@@@乙", "丙"], {
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(collision).toEqual(["T:甲@@@乙", "T:丙"]);
    expect(requests).toHaveLength(3);

    const deepEngine = new (loadEngines(handler).MicrosoftEngine)();
    const inputs = Array.from({ length: 20 }, (_value, index) => `s${index}`);
    const deepResult = await deepEngine.translate(inputs, {
      targetLanguage: "en",
      sourceLanguage: "zh",
    });
    expect(deepResult).toEqual(inputs.map((input) => `T:${input}`));
    expect(requests.length).toBeGreaterThan(inputs.length);
  });

  it("TranslationManager batches DeepL by encoded bytes using engine-aware limits", async () => {
    window.BTE = {};
    new Function("window", throttleSource)(window);
    for (const source of Object.values(engineSources)) new Function("window", source)(window);
    new Function(
      "window",
      readFileSync(resolve(process.cwd(), "translation/TranslationManager.js"), "utf8")
    )(window);
    const settings = {
      enabled: true,
      targetLanguage: "en",
      serviceOrder: ["deepl", "google"],
      enabledServices: ["deepl", "google"],
      deepl: { apiKey: "key:fx", endpointMode: "auto" },
      azure: { apiKey: "", region: "" },
      baidu: { appid: "", secret: "", plan: "standard" },
      youdao: { appKey: "", appSecret: "" },
      papago: { clientId: "", clientSecret: "" },
      optimizeUsage: false,
      learn: { properNouns: false, glossary: false },
      areas: { page: true },
      bilingual: { page: "off" },
    };
    const manager = new window.BTE.TranslationManager({ getSettings: () => settings });
    manager.settings = settings;
    const engine = manager.engines.deepl;
    const txt = "你".repeat(4000);
    const items = [0, 1, 2, 3].map((i) => ({ key: String(i), text: txt }));
    const batches = manager.buildBatches(items, engine, manager.buildEngineOptions("deepl", { targetLanguage: "en" }));
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) {
      const bytes = batch.reduce((sum, item) => sum + engine.measureBatchUnit(item.text), 0);
      expect(bytes).toBeLessThanOrEqual(engine.batchLimits().maxChars);
    }
    const smallEngine = {
      batchLimits: () => ({ maxItems: 10, maxChars: 10 }),
      measureBatchUnit: (text) => text.length,
    };
    const smallItems = [
      { key: "0", text: "aaaaaa" },
      { key: "1", text: "bbbbbb" },
      { key: "2", text: "cccc" },
      { key: "3", text: "dddd" },
    ];
    const packed = manager.buildBatches(smallItems, smallEngine, {});
    expect(packed.map((batch) => batch.map((item) => item.key))).toEqual([
      ["0", "2"],
      ["1", "3"],
    ]);
  });

  it("marks all built-in engines as authoritative for null results", () => {
    const api = loadEngines(() => ({ ok: true, status: 200, text: "[]" }));
    const names = [
      "GoogleEngine",
      "DeepLEngine",
      "MicrosoftEngine",
      "AzureEngine",
      "BaiduEngine",
      "YoudaoEngine",
      "PapagoEngine",
      "YandexEngine",
    ];
    for (const name of names) {
      expect(new api[name]().reportsErrors, name).toBe(true);
    }
  });

  it("does not fall back to direct fetch when background messaging fails", async () => {
    const api = loadEngines(() => ({ ok: true, status: 200, text: "{}" }));
    globalThis.chrome.runtime.sendMessage = (_message, callback) => {
      globalThis.chrome.runtime.lastError = { message: "runtime down" };
      callback(undefined);
    };
    const engine = new api.DeepLEngine();
    await expect(engine.request("https://example.test/translate", {})).rejects.toThrow("runtime down");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rechecks Google cooldown inside the scheduled request task", async () => {
    const api = loadEngines(() => ({
      ok: true,
      status: 200,
      text: JSON.stringify([[["ok"]]]),
    }));
    const engine = new api.GoogleEngine();
    engine.cooldownUntil = Date.now() + 1000;
    engine.lastError = "rate-limited";
    await expect(engine.requestScheduled("你好", "auto", "en", 0)).rejects.toMatchObject({
      status: 429,
    });
    expect(requests).toHaveLength(0);
  });

  it("scopes the DeepL quota cooldown to the rejected key", async () => {
    const api = loadEngines((message) => {
      const body = new URLSearchParams(message.payload.body);
      const auth = String(message.payload.headers.Authorization || "");
      if (auth.includes("bad:fx")) {
        return {
          ok: false,
          status: 456,
          text: JSON.stringify({ message: "Quota exceeded" }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: JSON.stringify({ translations: [{ text: `T:${body.getAll("text")[0]}` }] }),
      };
    });
    const engine = new api.DeepLEngine();
    await expect(
      engine.translate(["一"], { deeplApiKey: "bad:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 456 });
    const ok = await engine.translate(["二"], { deeplApiKey: "good:fx", targetLanguage: "en" });
    expect(ok).toEqual(["T:二"]);
    const callsBefore = requests.length;
    await expect(
      engine.translate(["三"], { deeplApiKey: "bad:fx", targetLanguage: "en" })
    ).rejects.toMatchObject({ status: 456 });
    expect(requests).toHaveLength(callsBefore);
  });

  it("rejects malformed Bing payloads without recursively splitting them", async () => {
    let translateCalls = 0;
    const api = loadEngines((message) => {
      if (message.payload.url === "https://www.bing.com/translator") {
        return {
          ok: true,
          status: 200,
          text: 'IG:"ABC123" params_AbusePreventionHelper = [123,"token"] data-iid="translator.1"',
        };
      }
      translateCalls += 1;
      return { ok: true, status: 200, text: JSON.stringify([{}]) };
    });
    const engine = new api.MicrosoftEngine();
    await expect(
      engine.translateWithBingWeb(["一", "二"], { targetLanguage: "en", sourceLanguage: "zh" }, 0)
    ).rejects.toMatchObject({ status: 502, reason: "malformed-response" });
    expect(translateCalls).toBe(1);
  });

  it("applies Retry-After to Baidu HTTP rate-limit responses", async () => {
    const engine = new (loadEngines(() => ({
      ok: false,
      status: 429,
      retryAfter: "2",
      text: "Too Many Requests",
    })).BaiduEngine)();
    const before = Date.now();
    await expect(
      engine.translate(["你好"], {
        baiduAppid: "appid",
        baiduSecret: "secret",
        targetLanguage: "en",
      })
    ).rejects.toMatchObject({ status: 429, reason: "rate-limited" });
    expect(engine.retryAfterUntil).toBeGreaterThanOrEqual(before + 1900);
  });
});
