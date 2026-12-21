# Rare

Rare is an AI conversation workspace with responsive desktop/mobile layouts, local conversation history, light/dark appearance, prompt suggestions, copyable text responses, and private workspace access. This repository previously contained only a project description.

## Run locally

Requires Node.js 22 or newer.

```sh
npm ci
npm test
npm run build
npm start
```

Open http://localhost:3000 (or the configured `PORT`). The site and health endpoint work immediately; AI responses remain disabled until a real provider is configured.

## Enable genuine AI responses

Set the following environment variables using your server's secret manager or local shell. Do not put credentials in source code or a public browser:

* `OPENAI_API_KEY`: your private API key.
* `OPENAI_MODEL`: a Chat Completions-compatible model available to your provider account.
* `RARE_ACCESS_CODE`: a strong, random workspace code at least 16 characters long, shared only with authorized workspace users.
* `OPENAI_BASE_URL` (optional): a trusted Chat Completions-compatible API base URL supporting `max_completion_tokens` and ending in `/v1`. Defaults to the official OpenAI API.

Enter the workspace access code using the in-app **Workspace access** control. Code and provider key are not stored in chat history. Conversation content is saved in the current browser's local storage after successful responses and transmitted to the configured provider for generation. Delete conversations from the sidebar; avoid using sensitive information on shared devices. Unsent drafts use session storage when available and are restored after reloading the same tab. Successfully sent drafts and drafts explicitly discarded by starting or switching conversations are removed; the workspace access code is never saved to either browser store. If the tab is closed, storage is cleared or unavailable, or the browser restores a session differently, draft recovery is not guaranteed. Requests cap completion tokens at 1,800 and include up to 30 recent messages within a bounded context. Provider requests can incur charges: keep the code private and configure spending limits with your provider. Public UI remains accessible, but requests to the paid endpoint require the access code and are rate limited. This is a single-workspace design, not an enterprise multi-user auth system.

## Deploy to Render

The included Blueprint proposes a free Node web service with `/api/health` as the health check. Build command: `npm ci && npm test && npm run build`. Start command: `npm start`. It contains no secret values. Deploy first without credentials, then configure the provider environment variables in the Render Dashboard if you choose to enable real AI. The service cannot generate replies until all three required settings are supplied.

## Verification

`npm test` validates health, static assets, disabled-provider behavior, access-code protection, cross-origin rejection, and upstream success/failure using isolated test fixtures. No paid AI requests are made during tests.

Optional Playwright responsive test (requires Python Playwright and compatible Chromium). Start the app on port 4179 and run:

```sh
RARE_CHROMIUM_PATH=/path/to/chromium python tests/responsive_smoke.py
```

It exercises 320, 390, 768, 1024 and 1440 px views, mobile navigation, theme changes, workspace access, explicitly labeled mocked chat results and local history persistence. Live provider integration requires externally configured credentials and is not covered by the fixture test.

### Free CDN frontend (recommended on Render)
Use the static site at https://rare-ai-app.onrender.com for the fast-loading interface. The separate Node API remains at https://rare-ai.onrender.com. The CDN frontend loads independently of free backend cold starts, safely retries status checks, and shows backend availability without sending a prompt. No provider keys are bundled into the frontend; the API requires the same workspace access code when configured. The original Node site remains available. Both origins keep their own browser-local chat history.

Static-site build: `npm run build:static`; publish directory: `dist`.

### Cold-start research pilot

See [research/cold_start/README.md](research/cold_start/README.md) for a reproducible, offline, matched browser experiment using this release's real frontend code and entirely synthetic API/startup faults. It does not test provider answers or live Render latency. To exercise draft recovery locally, run `RARE_CHROMIUM_PATH=/path/to/chromium python tests/draft_smoke.py` against the same preview server as the responsive test.
