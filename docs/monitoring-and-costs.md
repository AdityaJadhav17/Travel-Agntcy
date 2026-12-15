# Monitoring travel search usage and cost

The supervisor writes travel_usage records at INFO level when its LangChain models finish or fail. Model roles are intent, extraction, reflection and default. The counters separate cached input tokens, regular input tokens and generated tokens. Missing usage metadata is flagged. The provider services emit one timed event per actual outbound attempt, including failed attempts. Cache hits and joined requests have separate events. The report excludes nested transport and header timings from the attempt count.

## Read a bounded window

In a terminal at the project root with the Python environment active, run

```powershell
docker compose logs --since 15m --no-color travel-supervisor flight-agent hotel-agent activity-agent |
    python scripts/summarize_travel_timings.py
docker compose logs --since 15m --no-color travel-supervisor flight-agent hotel-agent activity-agent |
    python scripts/travel_costs.py
```

The first report shows sample counts, median and p95 times, and unsuccessful calls. Inspect first_result, stream, conversation_queue, provider_queue, return_deadline and each model stage together. A return_deadline event measures how long a lookup ran before timing out. It may coincide with a cancelled provider span. HTTP completion alone does not guarantee a usable fare. Compare with terminal outcomes and the [browser measurements](measuring-latency.md).

The second report prints counts even without a rate card. Estimated USD is null if observed usage is missing prices, a model call lacks usage, or there are no events. Never treat a missing amount as zero. The report reads existing logs and makes no network requests. Keep the original logs private. Limit access to runtime logs and configure retention outside the app.

## Estimate spend

Create a local JSON file under the ignored .runtime directory. Supply your contracted USD price per provider attempt and token prices per million for each active model role. The following values are illustrative arithmetic inputs only.

```json
{
  "provider_per_attempt": 0.01,
  "intent_uncached_input_per_million": 2,
  "intent_cached_input_per_million": 1,
  "intent_output_per_million": 5
}
```

Repeat the three token entries for each role named in missing_rates. Use regular input pricing for cached tokens if there is no discount. Keep each measurement interval within one pricing and model configuration. If provider billing is subscription-based, choose a marginal or blended cost deliberately.

```powershell
docker compose logs --since 1h --no-color travel-supervisor flight-agent hotel-agent activity-agent |
    python scripts/travel_costs.py --rates .runtime/rates.json
```

This estimates logged work. It cannot account for missing log segments, hidden SDK retries, plan credits or vendor-specific billing rules. Reconcile estimates with the account dashboard. Keep vendor budget limits enabled. The app's prompt quota controls requests, and does not impose a dollar ceiling. The project does not deploy an external monitoring or alerting service.


## Offline performance dashboard

Generate a local HTML snapshot with the same rate card. Omit `--rates .runtime/rates.json` to inspect usage without pricing.

```powershell
docker compose logs --since 1h --no-color travel-supervisor flight-agent hotel-agent activity-agent |
    python scripts/performance_dashboard.py --output .runtime/dashboard.html --rates .runtime/rates.json --title "Last hour"
```

Open the file locally. To add a comparison, supply `--compare before.jsonl after.jsonl` with two complete outputs of `scripts/benchmark_search_load.py` run under matching settings. The comparison is independent of the timing window. No logs, conversation IDs or prompt text are embedded. Use a non-sensitive title. The HTML loads no external resources.

Only services and events included in the input count toward spend. Check for missing roles and lost logs before interpreting totals. A fixture report without model usage cannot establish real-world cost.
