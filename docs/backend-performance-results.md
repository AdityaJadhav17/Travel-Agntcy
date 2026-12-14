# Backend performance results

14 December 2026 · Python 3.13 in the isolated Linux CI stack

Four passes of 251 requests completed, including 211 streaming requests, 20 nonstreaming trips and 20 saved-flight checks per pass. Streaming result kinds matched the baseline in every scenario. The [audit](backend-performance-audit.md) describes the workload and reproduction steps. The baseline was refreshed immediately before these changes, including the earlier stream completion fix. The final pass used the default model path and a per-store SQLite writer queue.

## End-to-end measurements

All times are milliseconds. Delta is the change in median elapsed time. Negative values mean faster responses. Each concurrency case consists of five waves. The first trip after health checks is excluded from the table because each run has only one such sample.

| Scenario | n | Baseline | Final | Delta | Baseline p95 | Final p95 |
|---|---:|---:|---:|---:|---:|---:|
| Replay | 20 | 2.40 | 2.26 | -5.8% | 3.20 | 2.76 |
| Flights | 20 | 445.83 | 433.15 | -2.8% | 453.76 | 441.35 |
| Hotels | 20 | 441.17 | 432.58 | -1.9% | 450.08 | 438.23 |
| Full trip | 20 | 462.88 | 447.88 | -3.2% | 469.69 | 461.26 |
| Over budget | 20 | 455.35 | 441.69 | -3.0% | 476.07 | 447.00 |
| Initial flight for comparisons | 10 | 436.19 | 426.56 | -2.2% | 446.29 | 430.53 |
| Nearby airports | 10 | 489.61 | 489.88 | +0.1% | 516.38 | 547.10 |
| Flexible dates | 10 | 81.76 | 77.15 | -5.6% | 89.04 | 130.57 |
| 4 independent chats | 20 | 484.01 | 475.37 | -1.8% | 495.37 | 502.03 |
| 8 independent chats | 40 | 517.28 | 517.52 | +0.0% | 589.69 | 578.76 |
| 4 concurrent turns in one chat | 20 | 1120.01 | 1102.33 | -1.6% | 1802.45 | 1775.42 |
| Full trip without streaming | 20 | 456.06 | 441.00 | -3.3% | 460.54 | 465.26 |
| Saved fare check | 20 | 13.14 | 10.88 | -17.2% | 15.18 | 13.42 |

Warm full trips reached the first structured result in 424.65 ms before and 417.89 ms after. Median elapsed time outside the measured model stages changed from 60.87 to 45.88 ms. The fixture sleeps 400 ms during extraction, so small gains and regressions should be interpreted cautiously. Local scheduling, filesystem performance and agent transport vary. These runs cannot predict production model latency, throughput or provider cost.

Tail latency needs further measurement. The p95 for nearby airports rose by 30.72 ms and flexible dates by 41.53 ms. Each had ten observations, so its p95 is the single slowest response. Eight-chat median was flat. Repeat the comparison scenarios with more samples and real provider timing before deciding whether to change concurrency limits.

## Matching and memory

The matcher prepares prices, arrivals and check-in windows once per offer, reuses time and stay length conversions within the search, and retains only the best pair. It still evaluates every eligible combination in order. The original and updated matchers returned equal complete results across 2,500 deterministic generated cases covering ties, invalid quotes, missing data, lodging requirements and overnight arrivals.

| Flights x hotels | Baseline median ms | Final median ms | Speedup |
|---|---:|---:|---:|
| 1x1 | 0.037 | 0.051 | 0.73x |
| 3x20 | 1.369 | 0.141 | 9.68x |
| 3x100 | 6.913 | 0.436 | 15.85x |
| 25x100 | 55.246 | 1.093 | 50.57x |
| 100x100 | 248.445 | 3.943 | 63.01x |

Across ten 3 x 100 profiles, strptime calls dropped from 18,030 to 180. The 100 x 100 case is a synthetic stress test. Peak traced Python allocations fell from 8,168,622 to 58,159 bytes (99.3% lower). At 60 pairs they changed from 47,831 to 11,550 bytes. This measures allocations during matching only. The fixture typically scored just two pairs per full trip. Extra preparation and instrumentation have a fixed cost for tiny inputs.

## SQLite and concurrency

A separate serial in-process ASGI profile measured these medians over 20 warm full trips.

| Metric | Baseline ms | Final ms |
|---|---:|---:|
| Request elapsed | 457.46 | 440.38 |
| Supervisor process CPU | 17.31 | 14.26 |
| Load including dispatch | 5.02 | 0.45 |
| Save including dispatch | 11.72 | 7.38 |

Loads use a consistent read snapshot. The first save creates a conversation only if it has no tombstone, in the same transaction as the revision check. Schema setup runs once per store. The first optimization pass without a writer queue took 533.77 ms median and 597.43 ms p95 at eight independent chats. The final version queues writes locally before SQLite contention. Cross-process revision checks and per-chat turn ordering remain in place. These are short runs, so the difference cannot be attributed solely to the writer queue.

## Model and provider experiments

With the optional combined decision flag on the intermediate build, the two model stages became one on 172 eligible prompts. Across 231 prompt requests the model stage count dropped from 392 to 220. Warm full-trip median was 453.64 ms with the flag and 452.80 ms without. Both modes used the same deterministic extraction fixture and a nearly instantaneous classifier. Keep `TRAVEL_COMBINED_DECISION_ENABLED` off by default until live routing accuracy, fallback rates and latency are measured.

Duplicate departure tokens now share one return lookup within a search. A regression test verifies two calls for three candidates with two unique tokens and verifies a new lookup on the next search. The standard fixtures used distinct tokens, so provider attempts did not decrease in those workloads. No prices are cached across searches.

## Ongoing checks

See [backend percentiles](measuring-latency.md#backend-percentiles) for the log summarizer. The Python CI job runs `scripts/audit_backend_cpu.py --check` and retains the measurements in `matching.jsonl`. The initial limits are 5 ms median for 300 pairs, 75 ms for 10,000 pairs and 1 MB of traced allocations for 10,000 pairs. They allow for slower shared runners. Tighten them with runner history. The network and SQLite timings are diagnostic only.

Local validation passed Ruff, dead-code checks, the performance budgets and 384 travel tests with 100% line and branch coverage of the modules selected by `.coveragerc`.
