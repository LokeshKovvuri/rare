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

Open http://localhost:3000 (or the configured `PORT`). The site and health endpoint work immediately. Choose on-device AI for no-key chat, or configure a real server provider for server AI.

## Enable genuine AI responses

Set the following environment variables using your server's secret manager or local shell. Do not put credentials in source code or a public browser:

* `OPENAI_API_KEY`: your private API key.
* `OPENAI_MODEL`: a Chat Completions-compatible model available to your provider account.
* `RARE_ACCESS_CODE`: a strong, random workspace code at least 16 characters long, shared only with authorized workspace users.
* `OPENAI_BASE_URL` (optional): a trusted Chat Completions-compatible API base URL supporting `max_completion_tokens` and ending in `/v1`. Defaults to the official OpenAI API.

Enter the workspace access code using the in-app **Workspace access** control and verify it against the server (verification does not call the model or incur provider charges). Code and provider key are not stored in chat history. Conversation content is saved in the current browser's local storage after successful responses and transmitted to the configured provider for generation. Delete conversations from the sidebar; avoid using sensitive information on shared devices. Unsent drafts use session storage when available and are restored after reloading the same tab. Successfully sent drafts and drafts explicitly discarded by starting or switching conversations are removed; the workspace access code is never saved to either browser store. If the tab is closed, storage is cleared or unavailable, or the browser restores a session differently, draft recovery is not guaranteed. Requests cap completion tokens at 1,800 and include up to 30 recent messages within a bounded context. Provider requests can incur charges: keep the code private and configure spending limits with your provider. Public UI remains accessible, but requests to the paid endpoint require the access code and are rate limited. This is a single-workspace design, not an enterprise multi-user auth system.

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

## No-key local AI (optional)

Choose **Try no-key AI on this device** or the **Server AI · switch to local** mode button. The explicit consent panel explains the approximate 165 MB first download; cancel without downloading or select **Download & enable local AI**. The browser fetches the public model from Hugging Face and the self-hosted runtime from this app. No prompt is transmitted to Rare's server or Hugging Face in local mode. The model is loaded in a dedicated Web Worker and uses WASM on the device, with one thread and no GPU requirement. It is a very small English-language model, with limited reasoning and potentially incorrect answers, not a substitute for a capable hosted LLM. It generates up to 96 tokens at a time and accepts short messages (up to 1,800 characters). Low-memory or older mobile browsers may fail. Progress, cancellation, timeout, and clear retry errors preserve the unsent draft; stopping a generation unloads the worker, and a subsequent enable may reuse browser-cached weights. Server and local conversation histories are kept distinct so local history is never silently sent to the remote provider.

- Model: [HuggingFaceTB/SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct), Apache-2.0, pinned revision `12fd25f77366fa6b3b4b768ec3050bf629380bac`.
- Quantized ONNX weights: `onnx/model_quantized.onnx`, 137,147,981 bytes, SHA-256 `ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39`; fetched only after opt-in, never committed.
- Runtime: [Transformers.js 3.8.1](https://huggingface.co/docs/transformers.js/v3.8.1/en/installation), self-contained browser distribution and ONNX WASM assets copied from pinned npm dependencies at build. Their license and upstream attribution notices are published with the runtime. No third-party scripts are fetched at chat time. No package install scripts execute, as only browser assets are needed.
- Local browser verification: real model and UI produced nonempty replies using exactly the pinned weights over a test-only loopback transport. No model-generated correctness or device performance guarantee is claimed. Reproduce using `tests/local_model_smoke.py` on the real application, or `tests/serve_pinned_model.py` with locally downloaded model assets. The loopback path changes only the model transport URL, not inference code or results.

Server AI is still disabled until a legitimate provider key, model, and private workspace code have been configured. Local inference does not require any of those.
