# Usable Before Ready: A Controlled Browser Experiment on Frontend–Backend Cold-Start Isolation in Rare AI

**Technical research draft | 21 December 2026**
Author/contributor details and target venue require confirmation before submission.

## Abstract

A low-cost web application can become unavailable at its first user interaction when its frontend and API share a suspended web service. Separating static user interface delivery from backend compute may preserve work that does not require the API. We evaluate this architecture using the actual released frontend of Rare AI, a chat workspace, in a deterministic browser replay. We conduct 30 trials (five matched pairs for each of three profiles: warm, injected HTTP 502, and injected connection timeout), using synthetic gateway readiness times and mock status/chat responses. Median time to an editable composer falls from 2190 to 368 ms in the 502 profile and from 3565 to 575 ms in the timeout profile. All ten split-architecture fault trials accept draft input before simulated gateway opening; none of the ten co-hosted fault trials do. However, the median time to a first mock reply increases from 3312 to 4203 ms and from 4109 to 4814 ms, respectively. The fixed status-retry interval can overshoot simulated recovery. All trials complete and retain the entered draft until status recovery. This experiment demonstrates a bounded trade-off: local task progress can become available earlier without accelerating the backend-dependent task. These are simulated-browser results, not production cold-start or model-latency measurements.

**Index terms:** fault isolation, cold starts, web performance, browser testing, progressive availability, deployment architecture.

## I. Introduction

Free web-service compute may suspend after an inactivity interval; Render documents a 15-minute inactivity policy for free web services [1]. A user opening an application can consequently encounter a gateway error before any meaningful UI appears. This was the observed motivation for changing Rare AI from a single web service serving both UI and API to a static site delivering the same UI with a separate Node.js API. The public interface can be delivered independently, while the backend may remain unavailable.

Cold-start research often studies invocation latency and resource overhead. Our question is distinct: **can an independent frontend accept a meaningful local task before the backend is ready, and what cost does this impose on the complete task?** We examine the ability to enter a prompt, the time to valid provider-status indication, and the time to a rendered mock reply. Our contribution is a reproducible small engineering case study and task-specific measurement protocol. We do not claim that separating static assets and backend compute is itself novel or that this pilot establishes general or production-wide superiority.

## II. Related work

Copik et al.'s Serverless Benchmark Suite (SeBS) [2] supplies an established method for performance assessment across serverless workloads, including cold and warm evaluation. The present study instead isolates the browser interaction of a web application behind a simulated initially unavailable gateway. Google's user-centric performance guidance [3] emphasizes observed user experience rather than treating a network or paint event as a complete measure of usability. Its custom metrics guidance [4] motivates identifying an application-specific milestone. Here, the milestone is verified text entry in the composer, followed separately by backend-status readiness and response completion.

## III. Architecture and hypotheses

**Figure 1. Logical paths.**

```
Co-hosted: browser ── gateway ── sleeping/ready web service
                                  ├─ HTML, CSS, JS
                                  └─ status and chat API

Split:     browser ── independent static origin ── HTML, CSS, JS
                └─── gateway ── sleeping/ready web service
                                   └─ status and chat API
```

The code for handling provider status, local prompts, workspace access and chat responses is held fixed. Only delivery topology is changed: the same-origin co-hosted document is gated by the backend's simulated readiness; the split document is delivered independently with a cross-origin API binding. In both cases, the application sends an initial status request and waits 3 s after a failed attempt before retrying; the harness retries failed document navigation after 350 ms. This models the actual frontend retry behavior and a deterministic automated navigation policy, rather than an assumption about real human retry behavior.

H1: independent static delivery reduces the time to verified editable input under gateway faults. H2: in at least one injected fault profile, the split arm’s median response completion time is not lower than the co-hosted arm’s median. H3: entered text is preserved until the provider-status check recovers.

## IV. Experimental method

We use the exact released Rare frontend from Git revision `d81ef4d651ffc5e033868fe93d8d12325a31ebee`; its tree matches deployed merge `e0cf5dd4b5345f041411c4c4a7d5b248d2eab520` [5]. The asynchronous Python Playwright harness loads these assets from Git and intercepts every requested URL. Two reserved synthetic origins represent static and API paths. No network connection is made to Render or an AI model. The browser uses a fresh context for every trial, 390×844 viewport and Chromium 158.0.8127.0 under Linux/Python 3.12.16. Run timestamp: 21 December 2026, 08:12:57 UTC.

Each fault profile sets readiness relative to the start of the trial, not the first backend request. A backend request issued before readiness receives either an immediate HTTP 502 or an injected connection timeout after 500 ms. These timeout faults are browser network errors, not Rare's actual 45-second fetch deadline. Once the gateway is available, status responses have an 80-ms fixture delay and the chat response a 120-ms fixture delay. Status responses contain a valid configured-provider object and the chat endpoint checks the exact fixture prompt and access-code header before providing a fixed string. The split origin is always available; the co-hosted origin is subject to the same backend fault profile.

| Profile | Synthetic startup delay | Pre-ready backend behavior |
|---|---:|---|
| Warm | 0 ms | No outage |
| Gateway 502 | 1400 ms | HTTP 502 |
| Connection timeout | 2400 ms | Abort after 500 ms |

Five independently reset pairs are run per profile, with randomized pair order and within-pair architecture order (seed 20261221). Each trial starts a monotonic timer before navigation, retries initial navigation as needed, enters a fixed synthetic prompt, checks it is unchanged once the UI shows "Access code required", then supplies a fixture code and sends once. The endpoint returns only the labeled fixture answer; no actual model is called. We report elapsed time from trial start to verified editable input, issuance of a valid mock status response, readiness displayed in the UI, and visible mock chat reply. We retain trial-level data and report denominators and descriptive medians/ranges rather than significance tests for a small exploratory sample.

## V. Results

**Table I. Median elapsed time in milliseconds, with min–max ranges in parentheses, five trials per cell.**

| Profile / topology | Editable composer | Valid mock status issued | UI ready | Visible mock reply |
|---|---:|---:|---:|---:|
| Warm / co-hosted | 461 (296–690) | 201 (148–531) | 467 (307–710) | 1145 (731–2355) |
| Warm / split | 466 (392–1127) | 319 (155–463) | 471 (400–1136) | 1243 (891–3538) |
| 502 / co-hosted | 2190 (1707–2591) | 1985 (1645–2301) | 2200 (1711–2616) | 3312 (2201–3353) |
| 502 / split | 368 (251–885) | 3354 (3252–3597) | 3395 (3264–3637) | 4203 (3687–4626) |
| Timeout / co-hosted | 3565 (3359–3825) | 3274 (3111–3540) | 3573 (3367–3838) | 4109 (3889–4606) |
| Timeout / split | 575 (213–1188) | 3970 (3694–4181) | 3991 (3720–4247) | 4814 (4205–5246) |

The split arm accepted a draft before the synthetic gateway opened in 10/10 fault trials compared with 0/10 co-hosted fault trials. All 30/30 trials completed and drafts survived until provider-status recovery. In the 502 profile, the median within-pair difference (split minus co-hosted) for composer entry was −1706 ms; for the timeout profile it was −2824 ms. The corresponding median differences for first mock answer were +1058 ms and +718 ms. Under warm conditions, group composer medians were similar (461 vs 466 ms), with substantial trial-to-trial variation. In both fault profiles, median document attempts fell from four to one in the split arm while median status attempts increased from one to two.

These findings support H1–H3 under the injected fault conditions. They also expose a trade-off: when static delivery allows an early failed status request, the fixed 3-s retry can occur well after the synthetic gateway becomes available. Cohosted navigation retries take a different path and can discover recovery sooner. Thus the earlier usable composer does not imply earlier API readiness or completion.

## VI. Practical implementation and follow-on work

The browser can display and accept prompts during an outage without sending them until a configured provider and access code are available. The development branch adds a separate recovery improvement: preserve an unsent prompt in tab-scoped session storage, restore it upon reload and associate it with its existing conversation when available; remove it after successful reply, explicit new/switch/delete interaction or an empty composer. Empty or malformed successful response bodies are treated as failures and restore the draft. The access code is memory-only. This is a local reliability improvement, not a claim of secure persistent storage or guaranteed recovery after closing the browser. It is tested separately from the historical frontend benchmark, so timing results above do not measure its performance or reload behavior.

A follow-on experiment should compare fixed status retry with bounded, jittered/adaptive retry strategies, controlling for retry counts, endpoint load and platform throttling. It should additionally repeat across a second application, multiple viewport/device/network profiles and genuine idle windows with independently verified cold/warm state. A real endpoint may remain intentionally unconfigured, so public status and UI availability should be measured separately from successful AI generation. We recommend testing any retry changes offline before exposing them to free-hosting traffic.

## VII. Threats to validity

The mock startup profiles deliberately isolate dependency timing. They are not estimates of live Render latency, platform outages or cold-start distributions. Startup time is anchored to trial start; real wake events may depend on the first request and concurrent arrivals. Playwright intercepts assets, API and preflight, so true DNS, TLS, CDN caching, route contention, remote CORS behavior, and network jitter are excluded. The API readiness measure is issuance of a fixture response, not an actual provider-readiness check. Chromium automation and the shared execution host introduce timing variability; only five pairs were run per profile. The scripted navigation-retry schedule, fixed app status retry, and interactions influence end-to-end timing. User perception or satisfaction is not measured; no human participants, private user prompts or workplace telemetry are involved. The sample is a single application, synthetic workloads and local execution; there are no production cost, model quality, or causality claims beyond the controlled design.

## VIII. Conclusion

Frontend/backend delivery separation can enable useful local work while a mock backend gateway remains unavailable. Under the injected 502 and connection-timeout profiles, users could enter prompts substantially earlier, but the fixed status retry allowed a slower full-task completion in the split arm. The strongest result is the separation of availability milestones, not a claim of universally faster cold starts. The bundled experiment and raw results support independent replication and provide a baseline for improved retry and draft recovery experiments.

## References

[1] Render, “Deploy for Free,” official documentation, section “Spinning down on idle,” accessed 21 Dec. 2026. https://render.com/docs/free#spinning-down-on-idle

[2] M. Copik, G. Kwasniewski, M. Besta, M. Podstawski and T. Hoefler, “SeBS: A Serverless Benchmark Suite for Function-as-a-Service Computing,” ACM/IFIP Middleware, 2021. https://arxiv.org/abs/2012.14132

[3] Chrome Developers, “User-centric performance metrics,” web.dev, accessed 21 Dec. 2026. https://web.dev/articles/user-centric-performance-metrics

[4] Chrome Developers, “Custom metrics,” web.dev, accessed 21 Dec. 2026. https://web.dev/articles/custom-metrics

[5] Rare AI, released frontend and static-host configuration, commit e0cf5dd4b5345f041411c4c4a7d5b248d2eab520, 21 Dec. 2026. https://github.com/LokeshKovvuri/rare/tree/e0cf5dd4b5345f041411c4c4a7d5b248d2eab520

**Availability:** the accompanying reproducibility package contains benchmark.py, trials.csv and summary.json, including source asset hashes. Authorship, originality review, submission-policy compliance, and expanded validation remain to be completed before journal/conference submission.
