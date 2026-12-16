# Return fares, agent throughput and live routing

14 December 2026 · Follow-up to [the caching and streaming benchmark](search-performance.md)

## What changed

- The flight agent gives remaining returns two seconds after the first verified fare on eligible, unfiltered preview searches. The original 18-second hard deadline still applies. Slow return quotes remain incomplete and the response says some returns could not be checked. This trades coverage for latency. A later, cheaper fare can be missed. Set TRAVEL_RETURN_GRACE_SECONDS=0 to disable the shorter deadline. Saved-fare rechecks, budget searches, explicit flight timing filters and requests without a checked preview retain the original behavior.
- With TRAVEL_PARALLEL_AGENTS_ENABLED=true in local Docker, the supervisor sends hotel and activity A2A requests over pooled private HTTP to the existing agents. Each agent still caps provider concurrency at three. The change lets independent chats make progress concurrently. Within a trip, hotels still wait for arrival checks and activities wait for the budget decision. Identity-enabled and alternative transport configurations retain their original routing. Turn the flag off to revert.
- [Usage monitoring](monitoring-and-costs.md) reports tokens by model role and provider attempts. [Security and privacy findings](../security_best_practices_report.md) include the outstanding dependency audit failure. See the [updated Compose defaults](deployment-readiness.md).

## Return lookup experiment

Three runs per setting with simulated return delays of 100, 260 and 5,200 ms. The median time to the first checked candidate was about 102 ms in both cases. Total enrichment fell from 5,204 to 2,106 ms (59.5% faster). Each run made four fixture requests. Three fares were checked with the original deadline and two with the new setting. This is a deterministic latency test, not evidence of the optimal grace period or live price quality.

## Matched load test with 100 ms delay per fixture call

Each version completed 320/320 synthetic full trips. The same CI build used the 30-second cache and both preview flags, with parallel agents and the shorter deadline toggled together. There was only one return per flight search, so the shorter deadline did not drop any fares. The first run with a misconfigured private network returned incomplete trips. It was discarded, the test endpoints were aligned with the local Docker bindings, and both configurations were measured again.

All table times are milliseconds. A negative change means faster completion. Each row is a single burst, in order, of independent chats on the same route. The 100 distinct-date chats used 300 provider calls in each configuration. The completed burst took 15.21 s before and 8.38 s after, about 6.6 versus 11.9 complete trips per second over the burst. Repeated dates used only three calls and had a slower median. Results are sensitive to local load, especially in short cache-heavy runs.

| Chats | Dates | Prior median | New median | Change | Prior p95 | New p95 |
|---:|---|---:|---:|---:|---:|---:|
| 10 | same | 1,166 | 1,053 | -9.7% | 1,193 | 1,080 |
| 10 | distinct | 1,457 | 1,133 | -22.3% | 1,937 | 1,287 |
| 50 | same | 1,359 | 1,415 | +4.1% | 1,498 | 1,546 |
| 50 | distinct | 5,133 | 3,365 | -34.4% | 7,519 | 4,243 |
| 100 | same | 2,432 | 3,255 | +33.8% | 2,713 | 3,511 |
| 100 | distinct | 9,919 | 7,113 | -28.3% | 14,672 | 8,282 |

## No artificial provider delay

The prior figures here and below are from the earlier caching build (50eff780) and the new figures are from the final run. These are separate runs with variable host load. The updated transport adds overhead for very fast providers and repeated searches. Rerun under deployment-specific traffic before sizing workers. These tests use simulated model extraction, isolated Docker services, disabled admission limits and no external API quota. The local owner deployment still limits active prompts to two.

| Chats | Dates | Prior median | New median | Change | Prior p95 | New p95 |
|---:|---|---:|---:|---:|---:|---:|
| 10 | same | 511 | 597 | +16.7% | 536 | 648 |
| 10 | distinct | 517 | 557 | +7.9% | 538 | 592 |
| 50 | same | 946 | 1,080 | +14.2% | 1,081 | 1,218 |
| 50 | distinct | 1,139 | 1,160 | +1.8% | 1,259 | 1,309 |
| 100 | same | 1,746 | 2,382 | +36.4% | 2,001 | 2,664 |
| 100 | distinct | 1,566 | 1,796 | +14.7% | 1,820 | 2,089 |

## Standard 251 requests

All completed. The initial startup sample is omitted. Both runs recorded 92 provider attempts and 932 cache hits. First structured results for warm full trips took 410.97 ms before and 410.42 ms after. There is no meaningful single-user speedup on this workload. In particular, the eight-chat and flexible-date rows regressed.

| Scenario | Prior median | New median | Prior p95 | New p95 |
|---|---:|---:|---:|---:|
| replay | 1.94 | 2.30 | 2.91 | 2.70 |
| flight | 430.30 | 430.85 | 437.11 | 439.55 |
| hotel | 431.35 | 428.73 | 455.19 | 435.64 |
| full | 440.09 | 439.29 | 450.44 | 457.98 |
| budget | 435.60 | 433.55 | 443.10 | 439.73 |
| seed | 428.69 | 430.57 | 442.30 | 443.78 |
| airports | 445.50 | 460.12 | 508.30 | 515.89 |
| dates | 28.31 | 44.77 | 88.16 | 105.38 |
| full-4 | 468.25 | 579.70 | 481.79 | 633.88 |
| full-8 | 507.52 | 703.16 | 536.89 | 778.68 |
| shared-4 | 1161.51 | 1100.53 | 1774.85 | 1758.75 |
| nonstream | 439.72 | 437.65 | 447.71 | 443.69 |
| recheck | 10.65 | 10.54 | 12.23 | 12.00 |

## Live model validation

The configured model processed twelve fixed, natural-language prompts. All eight search cases matched the expected selected fields, and all four non-search or prior-trip cases deferred correctly. These tests call the combined decision directly. They do not validate every generated field, production eligibility, or provider responses. The cases use synthetic content rather than customer data. Median was 2,092 ms overall, 2,326 ms for searches and 895 ms for fallback. Model usage totaled 48,199 input and 2,001 output tokens. Actual account prices were not assumed.

| Case | Decision | ms | Input tokens | Output tokens |
|---|---|---:|---:|---:|
| roundtrip | travel_search | 3709 | 4032 | 239 |
| one_way | travel_search | 2881 | 4012 | 225 |
| budget | travel_search | 2077 | 4036 | 235 |
| rooms | travel_search | 2956 | 4032 | 247 |
| activities | travel_search | 2109 | 3990 | 242 |
| family | travel_search | 2543 | 4042 | 275 |
| no_activities | travel_search | 2108 | 4040 | 250 |
| incomplete | travel_search | 1998 | 4009 | 200 |
| capability | fallback | 838 | 4003 | 18 |
| advice | fallback | 1561 | 3999 | 18 |
| change | fallback | 795 | 4003 | 18 |
| explain | fallback | 953 | 4001 | 34 |

## Reproduction

Follow the [fixture stack steps](search-performance.md#configuration-and-reproduction) with caching and both previews on for both passes. Set TRAVEL_PARALLEL_AGENTS_ENABLED to false and TRAVEL_RETURN_GRACE_SECONDS to 0 for the control, then true and 2 for the new path. Recreate the isolated stack between settings. The benchmark script reports both completions and incomplete results.

For the return experiment run the following from the repository root in a fresh PowerShell session with the project environment active.

~~~powershell
$env:PYTHONPATH = $PWD.Path
foreach ($grace in '0','2') {
    $env:TRAVEL_RETURN_GRACE_SECONDS = $grace
    python scripts/benchmark_travel_latency.py --preview --samples 3 --return-delays-ms 100 260 5200 --caps 3
}
~~~

The separate command `python scripts/evaluate_live_routing.py --live` uses configured model quota for up to 100 calls in pairs and prints only case labels, outcomes, field mismatches, timing and token counts. It does not make travel provider requests.
