# Travel search performance · 14 December 2026

The new version reduced repeat provider requests and improved completion under delayed load. Unique searches still queue under heavy traffic. The measurements below separate a live component probe from isolated API tests.

## Live probe

The [opt-in probe](../scripts/audit_live_search.py) sent a synthetic DFW–JFK trip for two adults to the configured OpenAI and SerpAPI accounts. These are individual component samples taken locally. No live load test was performed.

| Live stage | Elapsed |
|---|---:|
| Parameter extraction | 4,258 ms |
| Intent classification | 506 ms |
| Combined decision | 1,594 ms |
| First outbound preview from flight search start | 1,372 ms |
| First checked round trip from flight search start | 5,463 ms |
| Flight search returned 12 options | 18,015 ms |
| Hotels returned 18 options | 1,359 ms |
| Activities returned 15 options | 6,223 ms |

Both extraction paths matched the expected airport codes, party size and dates. The separate classifier recognized travel intent. Call order, startup and model variability confound the timing comparison. Keep combined decisions opt-in pending a larger routing and extraction evaluation. The flight search reached the 18 s return lookup deadline. The first checked fare was available 12.55 s before the search returned. This probe did not count how many returns completed.

A separate process with local caching enabled repeated the same provider inputs. Its first calls were already much faster, consistent with warm upstream inventory. Compare only consecutive calls in that process.

| Provider | First call ms | Immediate repeat ms | Count on both calls |
|---|---:|---:|---:|
| Flights | 148.64 | 0.56 | 12 |
| Hotels | 34.64 | 1.59 | 18 |
| Activities | 26.87 | 0.15 | 15 |

## API benchmark

The original build was f575c35a. The updated build enabled the 30 s cache and both flight preview flags. Each run used 211 streams and 40 additional requests including forced fare checks. The model fixture delays extraction by 400 ms. The timing logs contained 1,024 provider attempts before and 92 after, a 91% reduction on this repeat-heavy workload. This is a count of local fixture requests, not a production cost estimate.

| Scenario | Before median ms | After median ms | Before p95 ms | After p95 ms |
|---|---:|---:|---:|---:|
| replay | 1.6 | 1.9 | 2.0 | 2.9 |
| flight | 433.7 | 430.3 | 444.1 | 437.1 |
| hotel | 432.9 | 431.3 | 438.1 | 455.2 |
| full | 447.8 | 440.1 | 455.6 | 450.4 |
| budget | 440.8 | 435.6 | 447.6 | 443.1 |
| seed | 433.4 | 428.7 | 438.0 | 442.3 |
| airports | 466.9 | 445.5 | 483.7 | 508.3 |
| dates | 48.1 | 28.3 | 62.0 | 88.2 |
| full-4 | 462.7 | 468.2 | 473.9 | 481.8 |
| full-8 | 501.7 | 507.5 | 527.8 | 536.9 |
| shared-4 | 1114.2 | 1161.5 | 1798.5 | 1774.8 |
| nonstream | 438.7 | 439.7 | 449.7 | 447.7 |
| recheck | 10.5 | 10.7 | 14.0 | 12.2 |

The single initial request is excluded. The [earlier benchmark](backend-performance-audit.md) defines each scenario. Warm full-trip first structured results improved from 416.3 to 411.0 ms. Nearby dates improved by 41% at the median, but their p95 increased. Both comparison scenarios have only ten observations, so p95 is the slowest sample.

## Burst tests

Each row represents one burst of concurrent independent chats, before → after. Each requested a full trip between the same cities. Distinct dates still share activities. Each row used a different date range. Counts include the effect of earlier cache entries and, on timeout, potentially unfinished work. Median and nearest-rank p95 cover completed trips only. Each trip needed both flights and hotels. Authentication, prompt limits, external inference and provider quotas were excluded. These bursts do not establish sustained production capacity.

### Fixed 100 ms per provider request

The same code ran with cache and previews disabled, then enabled on a fresh stack. The new path also uses private HTTP streaming for eligible flights in place of the normal NATS request, so the differences reflect the combined changes. Both configurations kept the provider concurrency limit at three. Other local tests ran during parts of the experiment.

| Users | Dates | Complete | Provider calls | Median ms | p95 ms |
|---:|---|---:|---:|---:|---:|
| 10 | same | 10 → 10 | 40 → 4 | 1,982 → 1,162 | 2,922 → 1,198 |
| 10 | distinct | 10 → 10 | 40 → 30 | 1,821 → 1,513 | 2,762 → 1,994 |
| 50 | same | 50 → 50 | 200 → 3 | 6,185 → 1,400 | 10,865 → 1,552 |
| 50 | distinct | 50 → 50 | 200 → 150 | 6,148 → 5,185 | 10,845 → 7,574 |
| 100 | same | 95 → 100 | 382 → 3 | 10,954 → 2,108 | 20,029 → 2,398 |
| 100 | distinct | 94 → 100 | 387 → 300 | 11,441 → 10,078 | 20,443 → 14,858 |

Completion rose from 309/320 to 320/320. At 100 users the new path delivered the first checked or structured result at a median 1.28 s for repeated dates and 6.33 s for different dates. The latter still took 10.08 s to finish. A representative sustained workload with provider quota monitoring is the next useful test.

### No artificial provider delay

These bursts followed the standard API suite in the same process. All 320 requests in each version completed.

| Users | Dates | Complete | Provider calls | Median ms | p95 ms |
|---:|---|---:|---:|---:|---:|
| 10 | same | 10 → 10 | 40 → 3 | 515 → 511 | 542 → 536 |
| 10 | distinct | 10 → 10 | 40 → 30 | 503 → 517 | 534 → 538 |
| 50 | same | 50 → 50 | 200 → 3 | 878 → 946 | 1,037 → 1,081 |
| 50 | distinct | 50 → 50 | 200 → 150 | 889 → 1,139 | 1,021 → 1,259 |
| 100 | same | 100 → 100 | 400 → 3 | 1,721 → 1,746 | 1,983 → 2,001 |
| 100 | distinct | 100 → 100 | 400 → 300 | 1,293 → 1,566 | 1,582 → 1,820 |

The distinct-date 100-user median rose by 21%. The extra streaming work can outweigh savings when providers are effectively instant. Repeat the tests with realistic traffic distributions before sizing capacity. The normal local security settings limit active prompts separately.

## Configuration and reproduction

- The local Docker stack defaults to both preview flags enabled. Explicit environment settings take priority. Identity-enabled deployments keep the existing authenticated transport. Keep the private flight service off host ports. Early options are transient. Budget filters suppress early priced previews. Flight sorting is available while hotels load and separate quotes stay separate until completion.
- Each service owns a memory cache per event loop. The full provider URL and query, including party, filters, token and credential, are digested for the key. Only inventory lists from recognized engines are retained. Responses expire after 30 seconds by default, with a maximum of 60. Expired entries are evicted on access. Limits are 128 entries, 1 MiB per item and 16 MiB of serialized inventory per cache. Set TRAVEL_SEARCH_CACHE_SECONDS=0 to disable reuse. Errors, empty results and forced saved-fare refreshes bypass storage. A cancelled caller leaves shared work running until its last waiter exits.
- Use the [timing guide](measuring-latency.md) for cache hit and join counts. A join shares a pending provider request. Its timing is the time to join, not the subsequent wait.
- The synthetic live script requires --live, uses paid account quota and is excluded from CI. Set PYTHONPATH to the repository root and run it with the project Python environment. Use --providers-only to skip the model probes. Explicitly set TRAVEL_SEARCH_CACHE_SECONDS=30 to include immediate repeat probes.

For a fixture-only comparison run the following from the project root in PowerShell 7. Reserve the project name for disposable data. Use a fresh shell and set FIXTURE_PROVIDER_DELAY_MS to 0 to reproduce the undelayed case. For that case run the standard suite before the burst tests as shown.

~~~powershell
$env:FIXTURE_PROVIDER_DELAY_MS = '100'
$stack = @('compose','-p','travel-search-bench','-f','compose.ci.yaml')
docker @stack build python-checks
foreach ($enabled in @('false','true')) {
    $env:TRAVEL_SEARCH_CACHE_SECONDS = if ($enabled -eq 'true') { '30' } else { '0' }
    $env:TRAVEL_FLIGHT_PREVIEW_ENABLED = $enabled
    $env:TRAVEL_VERIFIED_FLIGHT_PREVIEW_ENABLED = $enabled
    try {
        docker @stack up -d --no-build --wait api
        if ($env:FIXTURE_PROVIDER_DELAY_MS -eq '0') {
            docker @stack exec -T api /app/.venv/bin/python scripts/audit_backend_latency.py
            docker @stack exec -T api /app/.venv/bin/python scripts/audit_backend_latency.py --secondary
        }
        docker @stack exec -T api /app/.venv/bin/python scripts/benchmark_search_load.py
    } finally {
        docker @stack down --volumes
    }
}
~~~

The [load script](../scripts/benchmark_search_load.py) prints sample count, median and p95 milliseconds in that order for each milestone. It also reports incomplete requests and elapsed wall time for each burst.
