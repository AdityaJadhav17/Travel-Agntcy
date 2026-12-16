# Travel deployment review · 15 December 2026

**Hold public deployment.** The private Compose setup now supports an owner and optional named accounts. Local access and loopback checks passed. The Python dependency gate remains red. No live configuration, production volume or provider credentials were changed.

## 15 December follow-up

- [Private accounts](local-security.md) isolate conversation storage, replay, deletion, quotas, browser history and saved flights. Use separate OS and browser profiles. Owner conversations keep their original IDs.
- The [optional backup service](recovery.md) rehearses restoration on every snapshot. The automated test recovered named-account history, a tombstone and quota counters. It rejected corruption and refused to overwrite a live database.
- npm audit found a new moderate transitive semver issue. Both nested copies were upgraded from 6.3.1 to 6.3.2 and the repeat audit was clean.
- The backend suite passed 406 tests with all 4,060 lines and 1,380 branches covered across the configured travel modules. All ten restart journeys passed. Fixture model calls fell from 77 to 73, with four combined decisions.

### Paired search measurements

Same 100 ms fixture delay as the previous review. Each column used a fresh volume, with all 320 independent conversations completing. The control used three concurrent flight lookups and separate model decisions. The candidate used four and combined first-turn routing. Hotel and activity concurrency stayed unchanged.

| Users | Dates | Control median | Candidate median | Control p95 | Candidate p95 |
|---:|---|---:|---:|---:|---:|
|10|Same|1,097|1,111|1,135|1,142|
|10|Distinct|1,151|1,055|1,314|1,224|
|50|Same|1,183|1,103|1,374|1,238|
|50|Distinct|3,345|2,804|4,128|3,587|
|100|Same|1,628|1,208|1,956|1,425|
|100|Distinct|6,753|5,106|8,274|6,651|

All times are milliseconds. At 100 distinct dates both runs made 300 provider calls. The additional flight slot increases possible request rate. Check account limits before enabling. The comparison measures both settings together. An earlier unpaired candidate run was substantially slower (9,452 ms for 100 distinct dates), so repeat under deployment conditions. A separate experiment capping preview streams at 18 hurt tail latency and was removed.

New Compose configurations default to combined routing and four flight slots when no provider cap is supplied. Existing explicit settings take precedence. Set `TRAVEL_FLIGHT_CONCURRENCY=4` and `TRAVEL_COMBINED_DECISION_ENABLED=true` to reproduce the candidate. Set the former to 3 and the latter to false for rollback. In the isolated CI stack use `FIXTURE_FLIGHT_CONCURRENCY` for the flight cap.

### Live model comparison

`python -m scripts.compare_routing --live` uses billable model calls, alternating order for the first eight synthetic search prompts. All eight cases passed in each mode. Median routing and extraction time fell from 3,139 to 1,771 ms. Input tokens fell from 34,529 to 32,193 and output from 2,198 to 1,871. One one-way case was slower. This small sample excludes provider search and answer generation. No dollar savings are inferred. The 100-case evaluation below covers the decision model directly.

## Release blockers

- The locked orjson 3.12.0 triggered PYSEC-2026-4403 through PYSEC-2026-4406. The [PyPI JSON feed](https://pypi.org/pypi/orjson/json) also listed all four for 3.13.0 without fixed versions during this run. Keep the gate active, update the lock when a compatible fixed version is published, and rerun the audit. npm reported zero findings.
- The [historical Identity key](../security_best_practices_report.md) requires revocation confirmation from the issuing account. Check the provider's audit history and replace any downstream copies. No old key was retrieved or tested. A clean current-source scan cannot verify revocation.
- Before shared hosting, review account provisioning, revocation, client storage, TLS with secure cookies, centralized limits, and encrypted off-device recovery. Validate with production-sized traffic and provider budgets before widening access.

## Operating checks

Run `python scripts/check_local_deployment.py` after changing the local Compose environment. This checks bindings, internal services, the unlock key configuration, and Identity settings in memory. See [local access](local-security.md). The optional observability profile disables anonymous Grafana and requires a private `GRAFANA_ADMIN_PASSWORD` at startup. Set it in the environment and use `COMPOSE_PROFILES=observability` when checking that profile. Existing Grafana installations may require a separate password reset.

Use the [offline dashboard](monitoring-and-costs.md) for bounded log windows. The model evaluation and fixture timings are separate experiments. Without a matching rate card and usage records, dollar totals are unavailable.

## 14 December baseline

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
- The [live routing evaluation](../scripts/evaluate_live_routing.py) passed 100/100 synthetic cases, including 80 search and 20 fallback cases. Median 1,959 ms and p95 3,109 ms with two concurrent calls, 402,173 input tokens and 19,300 output tokens. These are checks on intent and selected fields, with repeated patterns across routes. They do not measure real inventory quality or generalize to arbitrary conversations. Continue expanding follow-up and multilingual checks.
- Frontend lint, formatting, types, unused code and bundle budgets passed. Backend lint, unused code, CPU budgets and coverage passed. The private dashboard rendered at 375 and 1,280 pixels.
