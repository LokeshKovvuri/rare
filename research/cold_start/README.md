# Usable Before Ready — reproducibility package

**Status:** completed controlled browser replay; not a measurement of production cold-start latency. The manuscript is a research draft, not a submitted or accepted paper.

The motivation is Rare AI's original gateway error during free hosting startup and subsequent separation of the static UI from the Node API. Both experimental conditions use the same released frontend from commit `d81ef4d651ffc5e033868fe93d8d12325a31ebee`, whose Git tree is identical to deployed merge `e0cf5dd4b5345f041411c4c4a7d5b248d2eab520`. All HTTP requests in this experiment are intercepted by Playwright. No model, real API key, production data, network latency or paid cloud resource is involved.

## Reproduce

Install Python 3.12+, Playwright and compatible Chromium, then run from the repository root:

```sh
python -m pip install playwright
python -m playwright install chromium
python research/cold_start/benchmark.py --chromium /path/to/chromium --repetitions 5 --seed 20261221 --out /tmp/rare-replay
```

The measured run used Chromium 158.0.8127.0, Python 3.12.16, viewport 390×844, and a Linux environment. The script reads historical frontend assets from Git rather than any uncommitted edits. A compatible Chromium binary is required; on a system with a working Chromium, pass its executable path. Use a distinct output location to preserve our measured results.

## Artifacts

- `benchmark.py`: full asynchronous browser experiment with randomized pair order and matched synthetic gateway profiles.
- `results/trials.csv`: all 30 trials, including failures if any; durations in milliseconds.
- `results/summary.json`: environment, Git revision, source hashes, profile settings and grouped descriptive statistics.
- `manuscript.md`: technical research draft with results and references.

To inspect the app improvement independently, use the local browser regression in `tests/draft_smoke.py`. It tests session-storage draft recovery, isolation of independently opened tabs, correct existing-chat association, explicit discard, malformed reply recovery and absence of the access code from both browser stores. This feature is **not** part of the historical-release timing experiment.

## What the timings mean

- `composer_ms`: verified prompt text entered with an enabled Send button; not just paint or HTTP 200.
- `api_ready_ms`: mock gateway issued the first schema-valid configured status response (not the actual backend wake or a measured provider connection).
- `ui_ready_ms`: browser showed “Access code required” after successful provider-status parsing.
- `mock_chat_ms`: one fixture response visibly rendered after authorization and Send; includes automated interaction and a fixed mock reply delay, not LLM latency.
- `draft_retained`: entered prompt was unchanged at UI readiness. This historical run does not test tab reload; the separate draft smoke test does.
- `draft_before_ready`: text was entered before the fixture issued valid status; compare `composer_ms < startup_ms` for strict entry before synthetic gateway opening.

The static topology advances local composition during simulated outages, but its retry cadence may delay first usable API response. Do not interpret this result as faster backend initialization or guaranteed real-site availability.
