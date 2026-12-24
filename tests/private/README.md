# Private e2e test credentials

This README is tracked, but the private cookie file in this directory is local-only and ignored by Git. Do not commit cookie values or use a personal/main Bilibili account here.

Put test-account cookies in:

`tests/private/bilibili-cookies.json`

The file is loaded automatically by the Playwright extension fixture and injected into
the browser context before tests run. It accepts either:

- `{ "cookies": [ { "name": "...", "value": "...", "domain": ".bilibili.com", "path": "/" } ] }`
- `{ "cookie": "SESSDATA=...; bili_jct=...; DedeUserID=..." }`

Default cookie fields:

- `domain`: `.bilibili.com`
- `path`: `/`
- `secure`: `true`
- `sameSite`: `Lax` (when supplied)

To use another file, set `BTE_E2E_COOKIES_FILE` to its absolute path.

Values that are empty or still start with `PASTE_`/`YOUR_` are ignored, so the
placeholder file is safe to leave in place until you are ready to run authenticated
live-site tests.

Only use cookies for a dedicated test account. Treat this file as a secret.

Run the opt-in live homepage translation check with:

`npm run test:e2e:live`

It builds both local-unsigned artifacts and runs only the live Chromium homepage test,
using the cookies above and avoiding repeated live traffic.
