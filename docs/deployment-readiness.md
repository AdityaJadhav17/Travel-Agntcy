# Travel deployment review · 14 December 2026

**Hold public deployment.** The default Compose setup is intended for a single trusted owner. The local access and loopback checks passed. The Python dependency gate remains red. No production services were deployed.

## Release blockers

- The locked orjson 3.12.0 triggered PYSEC-2026-4403 through PYSEC-2026-4406. The [PyPI JSON feed](https://pypi.org/pypi/orjson/json) also listed all four for 3.13.0 without fixed versions during this run. Keep the gate active, update the lock when a compatible fixed version is published, and rerun the audit. npm reported zero findings.
- The [historical Identity key](../security_best_practices_report.md) requires revocation confirmation from the issuing account. Check the provider's audit history and replace any downstream copies. No old key was retrieved or tested. A clean current-source scan cannot verify revocation.
- For shared hosting, implement per-user authorization and conversation ownership, TLS with secure cookies, per-account limits, and a tested backup/restore procedure. Restart persistence alone does not establish disaster recovery. Validate with production-sized traffic and provider budgets before widening access.

## Operating checks

Run `python scripts/check_local_deployment.py` after changing the local Compose environment. This checks bindings, internal services, the unlock key configuration, and Identity settings in memory. See [local access](local-security.md). The optional observability profile disables anonymous Grafana and requires a private `GRAFANA_ADMIN_PASSWORD` at startup. Set it in the environment and use `COMPOSE_PROFILES=observability` when checking that profile. Existing Grafana installations may require a separate password reset.

Use the [offline dashboard](monitoring-and-costs.md) for bounded log windows. The model evaluation and fixture timings are separate experiments. Without a matching rate card and usage records, dollar totals are unavailable.

## Matched benchmark

Baseline commit `326515dc`. Each burst used new conversations, a 400 ms fixture extraction, 100 ms simulated provider delay, cache lifetime 30 seconds, parallel agents and both preview features. All 320 searches completed in each run. Times below are milliseconds. A single burst per scenario does not establish statistical significance.

| Users | Dates | Median before | Median after | p95 before | p95 after |
|---:|---|---:|---:|---:|---:|
|10|Same|1,123|1,058|1,142|1,078|
|10|Distinct|1,158|1,140|1,311|1,313|
|50|Same|1,327|1,070|1,432|1,205|
|50|Distinct|3,365|3,356|4,146|4,134|
|100|Same|2,685|1,532|2,928|1,773|
|100|Distinct|6,082|6,520|7,611|8,029|

At 100 matching searches, the median time to the first verified result improved from 1,083 to 901 ms. Provider calls remained at three. The supervisor now shares matching in-flight transport work and replays validated previews to late joiners. Completed responses are never held for reuse by the supervisor. Identity mode, saved-fare refresh and disabled cache bypass this optimization. Setting `TRAVEL_SEARCH_CACHE_SECONDS=0` disables both sharing and provider caching.

A fresh repeat with 100 ms delay measured 1,453 ms for matching searches and 6,614 ms for distinct searches at 100 users. The distinct-date slowdown of 7–9% versus the single baseline merits a controlled run with randomized ordering and provider queue measurements. Keep provider limits unchanged until quota and latency effects are known.

The separate 251-operation suite with no added provider delay measured full-trip median 439 to 431 ms and eight simultaneous full trips 703 to 479 ms. The 320-search no-delay run measured 100 matching searches at 2,382 to 1,497 ms and distinct dates at 1,796 to 1,754 ms. The dashboard counts 231 request timing records separately from the 20 fare rechecks.

## Quality evidence

- 214 Chromium and Firefox tests passed. Persistence survived API restart. All ten fixture conversation journeys passed with zero incorrect assumptions.
- The [live routing evaluation](../scripts/evaluate_live_routing.py) passed 100/100 synthetic cases, including 80 search and 20 fallback cases. Median 1,959 ms and p95 3,109 ms with two concurrent calls, 402,173 input tokens and 19,300 output tokens. These are checks on intent and selected fields, with repeated patterns across routes. They do not measure real inventory quality or generalize to arbitrary conversations. Keep combined routing opt-in until more diverse follow-up and multilingual checks are available.
- Frontend lint, formatting, types, unused code and bundle budgets passed. Backend lint, unused code, CPU budgets and coverage passed. The private dashboard rendered at 375 and 1,280 pixels.
