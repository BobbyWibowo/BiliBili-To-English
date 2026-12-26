import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backgroundSource = readFileSync(resolve(process.cwd(), "background.js"), "utf8");
const biliSender = { id: "ext-id", url: "https://www.bilibili.com/video/BV1" };
const biligameSender = { id: "ext-id", url: "https://wiki.biligame.com/example/Test" };
const popupSender = { id: "ext-id", url: "chrome-extension://ext-id/popup.html" };

let previousChrome;
let previousFetch;
let listeners;
let listener;
let fetchMock;

function makeResponse(text = "ok", status = 200, extra = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "",
    type: "basic",
    body: null,
    text: async () => text,
    ...extra,
  };
}

function setup() {
  listeners = [];
  const chrome = {
    runtime: {
      id: "ext-id",
      getURL: (path) => `chrome-extension://ext-id/${path}`,
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      getManifest: () => ({ content_scripts: [] }),
      lastError: null,
    },
    commands: { onCommand: { addListener: () => {} } },
    storage: {
      sync: {
        get: (_keys, callback) => {
          const data = {};
          callback(data);
        },
        set: (_value, callback) => callback?.(),
      },
      local: {
        get: (_keys, callback) => {
          const data = {};
          callback(data);
        },
        set: (_value, callback) => callback?.(),
        remove: (_keys, callback) => callback?.(),
      },
      onChanged: { addListener: () => {} },
    },
    scripting: { executeScript: async () => {} },
    tabs: {
      query: (_query, callback) => {
        const tabs = [];
        callback?.(tabs);
      },
    },
  };
  previousChrome = globalThis.chrome;
  previousFetch = globalThis.fetch;
  globalThis.chrome = chrome;
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock;
  new Function("chrome", backgroundSource)(chrome);
  listener = listeners[0];
}

function callBgFetch(payload, sender) {
  return new Promise((resolve) => {
    const handled = listener({ type: "bte:bgFetch", payload }, sender, (response) => {
      resolve(response);
    });
    if (!handled) resolve({ notHandled: true });
  });
}

beforeEach(() => {
  setup();
});

afterEach(() => {
  if (previousChrome === undefined) delete globalThis.chrome;
  else globalThis.chrome = previousChrome;
  if (previousFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = previousFetch;
});

describe("bte:bgFetch hardening", () => {
  it("trusts biligame.com subdomains as content senders", async () => {
    fetchMock.mockResolvedValue(makeResponse("ok"));
    const translate = await callBgFetch(
      {
        url: "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=hi",
        method: "GET",
        headers: {},
        credentials: "omit",
      },
      biligameSender
    );
    expect(translate).toMatchObject({ ok: true, text: "ok" });
    const biliApi = await callBgFetch(
      {
        url: "https://api.bilibili.com/x/player/v2?cid=1&bvid=BV1",
        method: "GET",
        credentials: "include",
      },
      biligameSender
    );
    expect(biliApi).toMatchObject({ ok: true, text: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("exposes Retry-After for rate-limited responses", async () => {
    fetchMock.mockResolvedValue(
      makeResponse("rate limited", 429, {
        headers: {
          get(name) {
            return String(name).toLowerCase() === "retry-after" ? "3" : null;
          },
        },
      })
    );
    const response = await callBgFetch(
      {
        url: "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=hi",
        method: "GET",
        headers: {},
        credentials: "omit",
      },
      biliSender
    );
    expect(response).toMatchObject({
      ok: false,
      status: 429,
      text: "rate limited",
      retryAfter: "3",
    });
  });

  it("allows every current engine, proper-noun, and subtitle target with forced credentials policy", async () => {
    const allowed = [
      {
        url: "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=hi",
        method: "GET",
        headers: {},
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://api.deepl.com/v2/translate",
        method: "POST",
        headers: {
          Authorization: "DeepL-Auth-Key key",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "text=hi&target_lang=EN",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://api-free.deepl.com/v2/translate",
        method: "POST",
        headers: {
          Authorization: "DeepL-Auth-Key key",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "text=hi&target_lang=EN",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://edge.microsoft.com/translate/auth",
        method: "GET",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://www.bing.com/translator",
        method: "GET",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://www.bing.com/ttranslatev3?isVertical=1&IG=ig&IID=iid.1",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "fromLang=zh-Hans&to=en&text=hi",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=en",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Ocp-Apim-Subscription-Key": "key",
          "Ocp-Apim-Subscription-Region": "eastus",
        },
        body: "[{\"Text\":\"hi\"}]",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://translate.yandex.net/api/v1/tr.json/translate?lang=en",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "text=hi",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://fanyi-api.baidu.com/api/trans/vip/translate",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "q=hi",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://openapi.youdao.com/api",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "q=hi",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://naveropenapi.apigw.ntruss.com/nmt/v1/translation",
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-NCP-APIGW-API-KEY-ID": "id",
          "X-NCP-APIGW-API-KEY": "secret",
        },
        body: "text=hi",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://www.wikidata.org/w/api.php?action=wbsearchentities&search=hi",
        method: "GET",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://api.bilibili.com/x/player/v2?cid=1&bvid=BV1",
        method: "GET",
        credentials: "include",
        sender: biliSender,
      },
      {
        url: "https://aisubtitle.hdslb.com/bfs/subtitle/abc.json",
        method: "GET",
        credentials: "omit",
        sender: biliSender,
      },
      {
        url: "https://upos-sz-mirror.bilivideo.com/file.json",
        method: "GET",
        credentials: "omit",
        sender: biliSender,
      },
    ];

    for (const request of allowed) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(makeResponse("ok"));
      const response = await callBgFetch(
        {
          url: request.url,
          method: request.method,
          headers: request.headers,
          body: request.body,
          credentials: "include",
        },
        request.sender
      );
      expect(response).toMatchObject({ ok: true, status: 200, text: "ok" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, init] = fetchMock.mock.calls[0];
      expect(calledUrl).toBe(new URL(request.url).toString());
      expect(init).toMatchObject({
        method: request.method,
        credentials: request.credentials,
        redirect: "manual",
      });
      const expectedHeaders = Object.fromEntries(
        Object.entries(request.headers || {}).map(([key, value]) => [key.toLowerCase(), value])
      );
      expect(init.headers).toEqual(expectedHeaders);
    }
  });

  it("blocks disallowed URLs, methods, headers, bodies, and redirects", async () => {
    const blockedUrls = [
      "https://attacker.example/",
      "http://translate.googleapis.com/translate_a/single",
      "https://user:pass@translate.googleapis.com/translate_a/single",
      "https://translate.googleapis.com:8443/translate_a/single",
      "https://translate.googleapis.com/translate_a/single/extra",
      "https://attacker.example/?x=.hdslb.com",
      "https://evil-hdslb.com/file",
      "https://api.bilibili.com/x/other",
    ];
    for (const url of blockedUrls) {
      fetchMock.mockReset();
      const response = await callBgFetch({ url, method: "GET" }, biliSender);
      expect(response).toMatchObject({ ok: false });
      expect(fetchMock).not.toHaveBeenCalled();
    }

    const blockedRequests = [
      { url: "https://translate.googleapis.com/translate_a/single", method: "DELETE" },
      {
        url: "https://translate.googleapis.com/translate_a/single",
        method: "POST",
        headers: { Cookie: "x=1" },
        body: "q=hi",
      },
      {
        url: "https://translate.googleapis.com/translate_a/single",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: { q: "hi" },
      },
      { url: "https://aisubtitle.hdslb.com/file.json", method: "GET", body: "x" },
      { url: "https://aisubtitle.hdslb.com/file.json", method: "GET", headers: { "X-Test": "1" } },
    ];
    for (const request of blockedRequests) {
      fetchMock.mockReset();
      const response = await callBgFetch(request, biliSender);
      expect(response).toMatchObject({ ok: false });
      expect(fetchMock).not.toHaveBeenCalled();
    }

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(makeResponse("", 302, { type: "opaqueredirect", ok: false }));
    const redirectResponse = await callBgFetch(
      { url: "https://translate.googleapis.com/translate_a/single", method: "GET" },
      biliSender
    );
    expect(redirectResponse).toMatchObject({ ok: false, error: "Redirect blocked" });
  });

  it("validates sender identity and origin", async () => {
    fetchMock.mockResolvedValue(makeResponse("ok"));
    const allowedRequest = {
      url: "https://translate.googleapis.com/translate_a/single",
      method: "GET",
    };

    expect(await callBgFetch(allowedRequest, { ...biliSender, id: "other" })).toMatchObject({ ok: false });
    expect(await callBgFetch(allowedRequest, { id: "ext-id", url: "https://evil.example/" })).toMatchObject({
      ok: false,
    });
    expect(await callBgFetch(allowedRequest, undefined)).toMatchObject({ ok: false });
    expect(await callBgFetch(allowedRequest, popupSender)).toMatchObject({ ok: true });
    expect(
      await callBgFetch(allowedRequest, { id: "ext-id", url: "about:blank", tab: { url: biliSender.url } })
    ).toMatchObject({ ok: true });

    const apiRequest = { url: "https://api.bilibili.com/x/player/v2?cid=1", method: "GET" };
    expect(await callBgFetch(apiRequest, popupSender)).toMatchObject({ ok: false });
    expect(await callBgFetch(apiRequest, biliSender)).toMatchObject({ ok: true });
  });
});
