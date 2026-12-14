# Backend performance audit

14 December 2026 · Working tree based on aaede83e · Python 3.13

**Keep the Python backend.** The strongest case for future Rust work is scoring large sets of flight and hotel combinations. Its cost depends heavily on how many offers actually reach the matcher. The only Rust code timed in this audit computes airport distances. It saved 0.05 ms over a simple Python prefilter.

## Original baseline before optimization

The measurements and recommendations below describe the original implementation. The reproduction commands use the current checkout. See the [implementation results](backend-performance-results.md) for the new measurements.

### What a traveler waits for

The isolated CI stack ran FastAPI, LangGraph, NATS, three agent services, HTTP provider fixtures and SQLite. A loopback client inside the Linux API container completed 211 streaming requests and 40 additional HTTP requests without request failures. The [model fixture](../tests/e2e/app.py) deliberately waits 400 ms during extraction. Classification is stubbed. Authentication and tracing were off. These results establish a local baseline. Live inference, external providers, production storage, internet latency, failure recovery and sustained capacity remain unmeasured.

All times are milliseconds. First event, first result, completion and remainder are medians. The first event can be just progress. First result includes partial structured results and falls back to completion for a result delivered only at the end. Remainder subtracts classification and extraction from each request before taking the median. It includes I/O and queues. The last column gives median agent calls and provider attempts. p95 uses nearest rank and is noisy with small samples.

| Streaming scenario | n | First event | First result | Done | p95 done | Remainder | Agent / provider |
|---|---:|---:|---:|---:|---:|---:|---:|
| First full trip after health checks | 1 | 2.1 | 621.3 | 798.8 | — | 396.5 | 3 / 4 |
| Exact request replay | 20 | 1.3 | 1.9 | 1.9 | 2.6 | 1.9 | 0 / 0 |
| Flights | 20 | 1.7 | 423.8 | 443.5 | 449.9 | 41.3 | 1 / 3 |
| Hotels | 20 | 1.7 | 420.0 | 438.6 | 441.3 | 35.8 | 1 / 1 |
| Full trip | 20 | 1.6 | 422.1 | 454.2 | 468.6 | 52.2 | 3 / 4 |
| Over budget | 20 | 1.6 | 421.8 | 446.5 | 458.1 | 44.8 | 2 / 3 |
| Initial San Luis Obispo flight | 10 | 1.7 | 422.0 | 438.7 | 459.7 | 36.5 | 1 / 2 |
| Nearby airports follow-up | 10 | 1.6 | 468.9 | 488.1 | 530.0 | 87.7 | 7 / 20 |
| Flexible dates follow-up | 10 | 1.7 | 59.3 | 73.7 | 138.3 | 73.7 | 7 / 14 |
| 4 independent chats | 20 | 2.8 | 443.5 | 483.0 | 498.8 | 81.1 | 3 / 4 |
| 8 independent chats | 40 | 4.2 | 462.8 | 512.4 | 581.4 | 111.2 | 3 / 4 |
| 4 simultaneous turns in one chat | 20 | 2.9 | 1096.1 | 1133.4 | 1824.2 | 731.4 | 3 / 4 |

Concurrency tests used five waves per case. The over-budget flow returned a partial result followed by guidance. The flexible-date follow-up skipped extraction. Replay reused the original request ID. New searches should never replay stale fares. Nonstreaming full trips took 457.6 ms median and 474.8 ms p95. Saved-flight rechecks took 11.9 ms median and 15.5 ms p95, with 20 samples each.

### Where the time goes

- **Supervisor.** Warm full trips spent 401.1 ms in simulated extraction. Two separate in-process ASGI runs of 20 serial full trips measured 15.6 and 17.3 ms median supervisor process CPU against 454.7 and 461.0 ms wall time. This excludes CPU in other services. Even halving supervisor CPU would save only about 8 ms if all of it lay on the critical path.
- **Storage and scheduling.** In those runs the median thread-dispatched load took 4.5–6.3 ms and save took 13.3–17.7 ms, including scheduling. A separate temporary SQLite database took 0.22 ms to load and 4.56 ms to load and save. The [store](../agents/supervisors/travel/conversations.py) checks schema on connection and takes an immediate transaction on load. Measure lock wait, thread dispatch and commit separately before changing transaction behavior. The data cannot attribute the eight-chat slowdown to SQLite alone.
- **Turn ordering.** [ConversationTurns](../agents/supervisors/travel/main.py) serializes turns within a conversation to preserve context. Keep this protection. Show queued state, prevent duplicate submits and measure queue wait separately.
- **Agent and provider calls.** Warm full trips had 19.4 ms of summed agent spans, including 8.1 ms of summed provider spans. Nearby and date comparisons had 93.1 and 90.0 ms of summed agent spans. Calls overlap, so adding those spans to elapsed time would double count. Median longest provider queue wait was below 0.01 ms in warm cases. Real quotas and retries could change this.
- **Existing optimizations.** In a local HTTP test, pooling reduced median call time from 4.91 to 0.43 ms and connections from 100 to 20 per 100 calls. Simulated return lookups with 25, 75 and 150 ms delays took 251.3 ms serially and 151.1 ms at the existing cap of three. Keep pooling and bounded concurrency. Check real rate limits before raising the cap.

## CPU and allocation experiments

[Flight–hotel matching](../agents/travel/travel_logic.py) evaluates the Cartesian product and retains candidates before choosing a winner. [Lodging checks](../agents/travel/lodging.py) repeatedly parse dates and times. These are isolated Linux wall times after warmup, with 20 samples per shape. The experiment cleared parsing caches between searches. Its synthetic hotels share three check-in hours.

| Flights × hotels | Median ms | p95 ms | Median with parsing reuse, ms |
|---|---:|---:|---:|
| 1 × 1 | 0.036 | 0.066 | — |
| 3 × 20 | 1.36 | 1.99 | 0.70 |
| 3 × 100 | 6.25 | 7.56 | 3.11 |
| 25 × 100 | 52.82 | 56.79 | — |
| 100 × 100 | 225.21 | 468.03 | 103.53 |

The last two rows are stress tests. The [provider adapter](../agents/travel/serpapi_tools.py) limits round-trip outbound enrichment to three tokens. One-way results can grow, and the display limit does not bound earlier matching work. Production size distributions are unknown.

A separate profile counted 18,030 strptime calls across ten 3 × 100 searches, consuming 0.139 of 0.233 profiled seconds. Peak Python allocations measured separately rose from 48,663 bytes at 60 pairs to 8,168,622 bytes at 10,000 pairs. These are traced allocations, not total process memory. The cache experiment checked combination counts only. It needs full output parity tests before deployment.

Other median costs were 0.110 ms for filtering 100 hotels, 0.005 ms for three flight quotes, 0.055 ms for building fixture cards and 0.011 ms for JSON encoding. These are low priorities.

### Direct Rust comparison

The [benchmark library](../scripts/audit_airport_kernel.rs) processes 634 prepacked US coordinates in one native call. Python filters and sorts the results within 200 miles of SBP. The Windows comparison used Python 3.13.11 and optimized rustc 1.100.1 on the same machine. Times include the native call boundary and exclude array setup. Each statistic uses 40 batches of ten calls.

| Candidate calculation | Median ms | p95 ms |
|---|---:|---:|
| Python scan | 0.365 | 0.462 |
| Python with +/-3° latitude prefilter | 0.135 | 0.186 |
| Rust distances plus Python filtering | 0.085 | 0.105 |

All three returned identical ordered codes and distances within 0.0000001 mile for eight US origins. Rust was 4.3× faster than the simple scan. The additional 0.05 ms over pruning is too small to justify packaging a native library. The separate [production lookup](../agents/supervisors/travel/graph/nearby_airports.py) includes more selection logic and took 0.435 ms warm on Windows and 0.742 ms on Linux. Loading the 4,008-airport catalog took 16.65 and 11.04 ms respectively. If needed, cache only static geographic selections keyed by search parameters and catalog version.

## Recommended sequence

1. Use the [timing guide](measuring-latency.md) to collect representative live p50 and p95 time to first result and completion, segmented by intent and concurrency. Add counts for pairs checked and separate spans for conversation queue, database work and model calls. Keep prompts and itinerary data out of metrics. Test the existing `TRAVEL_COMBINED_DECISION_ENABLED` flag against identical prompts and model settings, checking routing and extraction accuracy.
2. Normalize each flight arrival, hotel time and price once per search. Track the best candidate with stable ties and build detailed output only for the winner. Compare complete results for overnight stays, ambiguous timing, missing prices, budget boundaries and ties. Rerun the matrix and concurrent API benchmarks.
3. Investigate storage contention under sustained mixed traffic. Test schema initialization once per database and a read-only fast path where safe. Verify replay, expiry, cancellation and concurrent turn ordering before rollout. For comparisons, measure redundant provider calls and preserve arrival-dependent hotel dates.
4. Revisit Rust if optimized matching still consumes a material share of request time (suggested threshold 10%) or saturates CPU at target traffic. Benchmark one batched scorer with conversion costs included. Require identical winners, prices, evidence and ordering plus a measurable end-to-end p95 or throughput improvement. No Rust matcher was benchmarked here.

## Reproduce locally

From the repository root in PowerShell 7 with Docker Compose and the project Python environment, use a dedicated disposable stack. Leave preview and combined-decision flags at their CI defaults. Run the streaming benchmark first on a fresh stack. Use the dedicated project name only for these tests because cleanup deletes its test volume.

```powershell
New-Item -ItemType Directory -Force .runtime | Out-Null
docker compose -p travel-perf-audit -f compose.ci.yaml up -d --build --wait api
try {
    Get-Content -Raw scripts/audit_backend_latency.py | docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python - > .runtime/perf-api.jsonl
    Get-Content -Raw scripts/audit_backend_latency.py | docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python - --secondary > .runtime/perf-secondary.jsonl
    docker compose -p travel-perf-audit -f compose.ci.yaml logs --no-color --no-log-prefix api flight-agent hotel-agent activity-agent |
        Select-String -Pattern 'travel_timing \{|travel_request_timing \{' |
        ForEach-Object { $_.Line.Substring($_.Line.IndexOf('{')) } |
        Set-Content -Encoding utf8 .runtime/perf-stages.jsonl
    .venv/Scripts/python scripts/summarize_backend_audit.py
    Get-Content -Raw scripts/audit_supervisor_cpu.py | docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python -
    Get-Content -Raw scripts/audit_backend_cpu.py | docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python -
    docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python scripts/benchmark_provider_pool.py --samples 20
    docker compose -p travel-perf-audit -f compose.ci.yaml exec -T api /app/.venv/bin/python scripts/benchmark_travel_latency.py --samples 20 --return-delays-ms 25 75 150 --caps 1 3
} finally {
    docker compose -p travel-perf-audit -f compose.ci.yaml down --volumes
}
```

Optional Windows comparison in a separate PowerShell session with Rust installed. Load only the library compiled from the benchmark source.

```powershell
rustc -O --crate-type cdylib scripts/audit_airport_kernel.rs -o .runtime/audit_airports.dll
$env:PYTHONPATH = $PWD.Path
$env:TRAVEL_SECURITY_ENABLED = "false"
$env:TRACING_ENABLED = "false"
$env:IDENTITY_AUTH_ENABLED = "false"
$env:LLM_MODEL = "fixture"
$env:TRAVEL_CONVERSATION_DB = "$PWD/.runtime/bench.sqlite3"
.venv/Scripts/python scripts/audit_backend_cpu.py --kernel .runtime/audit_airports.dll
```
