# Measuring travel search latency

Open http://localhost:3000, unlock the app, and keep the tab and chat selected
throughout a search. Open DevTools → Console. Before a batch, run:

```js
window.__travelLatency.clear()
```

Submit a complete trip request. When it finishes, run:

```js
window.__travelLatency.print()
```

For counts, median and range across successful, eligible runs:

```js
window.__travelLatency.summary()
```

Each metric has its own sample count: clarification replies have a final-response
time but no useful-card time. Don't mix different request types when comparing
versions. Error and cancelled rows remain visible in `print()` but are excluded
from `summary()`.

All durations are milliseconds from the accepted submit handler, measured with
the browser's monotonic `performance.now()` clock:

| Field | Meaning |
| --- | --- |
| `firstOutboundPreviewMs` | First provisional outbound options given a browser rendering opportunity when the optional preview is enabled |
| `firstUsefulCardMs` | First checked round-trip preview or nonempty structured travel result committed and given a browser rendering opportunity |
| `finalResponseRenderedMs` | Successful final response committed and given a browser rendering opportunity, including clarification text |
| `terminalReceivedMs` | Successful terminal result consumed by the client; **not** network EOF |
| `endedMs` | Attempt settled, whether success, error or cancellation |
| `outcome` | Success, error or cancelled; absent while pending |
| `renderExcluded` | The chat/tab became inactive; omit this run from rendering comparisons |
| `backendTimingId` | Server-generated ID matching supervisor timing logs |

Rendering uses two animation frames after a React commit. This approximates a
paint opportunity; it does not measure pixels reaching the display, viewport
visibility, scrolling completion or every animation. Empty result sets and text
clarifications do not count as useful structured cards. A missing milestone is
not zero milliseconds. The client intentionally stops reading at the terminal
event, so DevTools' network duration can differ.

For a small comparison, use the same complete request in fresh chats, keep the
same model and configuration, and record 5–10 runs per version. Separate first
runs from subsequent runs and alternate versions when practical. Compare median
and range, and report sample counts and errors separately. Provider caching,
network conditions and model variability can affect results. Live searches cost
model/provider usage; this instrumentation adds no paid calls.

Retrieve a copy of the records with `window.__travelLatency.getMeasurements()`.
Only the newest 100 attempts are retained in memory, and reload clears them.
Diagnostics contain no prompts, travel details, keys or conversation IDs and
are not sent to an analytics service or saved in browser storage. Existing chat
history storage is separate. Retried requests get new measurement IDs even when
the app reuses its request ID for safe recovery.

To investigate a slow run, match `backendTimingId` to `request_id` in the
supervisor's `travel_request_timing` and `travel_timing` log records. These show
total API time, first bytes, model stages and A2A round trips. Search the same
ID in `flight-agent`, `hotel-agent` and `activity-agent` timing logs to find
provider calls. Concurrent return lookups overlap, so compare their longest
duration against the elapsed flight-agent stage. Browser and server durations
have different start boundaries.

## Validation — 2026-11-13

Docker validation passed: 235 backend tests, 142 Chromium/Firefox tests,
frontend lint/format/type checks and production build, plus Python lint. Browser
tests cover empty/first useful results, successful completion, clarification,
errors, Stop, background-chat exclusion, reload reset and retention of completed
samples when starting a new chat. Validation used synthetic streams and fixture
providers, with no paid searches. The existing frontend bundle-size warning
remains. No live latency improvement is inferred from these tests.

## Backend percentiles

Use a bounded log interval, one deployment version and a consistent workload.
Enable INFO for the logger named `lungo.travel.timing`. From the repository root,
pipe the log stream into the offline summarizer. For example, in PowerShell

```powershell
docker compose logs --since 15m --no-color travel-supervisor flight-agent hotel-agent activity-agent |
    .venv/Scripts/python scripts/summarize_travel_timings.py
```

Use the service names for your deployment. The script prints only recognized
metric names, counts, medians and nearest-rank p95. It skips unrelated lines.
Keep raw logs internal. Other application loggers may contain sensitive data.

- `stream` and `response` measure the HTTP lifecycle. A stream that carries an
  application error can still complete with HTTP 200. Check client outcomes too.
- `first_result` measures time from entry into the streaming handler to the first
  structured result, verified preview or structured terminal fallback. A partial
  result may precede a budget warning. Text-only turns without cards lack this sample.
- `conversation_queue` measures successful lock acquisition per conversation.
  `conversation_load` and `conversation_save` include thread scheduling, SQLite
  and serialization. Replayed turns skip saving.
- `plan_matching` measures preparation and scoring after rating filters.
  `evaluated_pairs` counts priced candidates before timing exclusions.
  Individual matching logs also report `eligible_pairs` after exclusions.
- Model stages include separate classification and extraction or the optional
  `combined_travel_decision`. Fallbacks can record both paths on one turn.
  Agent and provider measurements are per call and may overlap.

Use the request timing ID when filtering to a specific workload. Never use
prompts, city names or conversation IDs as metric labels. The offline report
does not upload any data or initiate model calls.
