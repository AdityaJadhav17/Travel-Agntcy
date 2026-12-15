"""Summarize a bounded export of travel timing logs without printing request IDs."""

import json
import re
import sys
from collections import Counter, defaultdict
from math import ceil
from statistics import median

STAGES = {
    "return_deadline", "first_result", "conversation_queue", "conversation_load", "conversation_save",
    "plan_matching", "parameter_extraction", "intent_classification",
    "combined_travel_decision", "a2a_round_trip", "provider_queue",
    "provider_cache_hit", "provider_cache_join", "flight_preview_round_trip",
    "hotel_search", "outbound_search", "activity_search", "return_lookup",
}


def summarize(lines):
    values = defaultdict(list)
    outcomes = Counter()
    for line in lines:
        match = re.search(r"travel_(request_)?timing (\{.*\})\s*$", line)
        if not match:
            continue
        try:
            row = json.loads(match[2])
        except ValueError:
            continue
        if match[1]:
            name = row.get("mode")
            if name not in ("response", "stream"):
                continue
            success = "completed"
        else:
            name = row.get("stage")
            if name not in STAGES:
                continue
            success = "success"
        if row.get("outcome") != success:
            outcomes[name] += 1
            continue
        values[name].append(row["duration_ms"])
        if name == "plan_matching" and "pairs" in row:
            values["evaluated_pairs"].append(row["pairs"])
    for name in sorted(set(values) | set(outcomes)):
        samples = sorted(values[name])
        yield {
            "metric": name, "unit": "count" if name == "evaluated_pairs" else "ms",
            "samples": len(samples), "unsuccessful": outcomes[name],
            "median": median(samples) if samples else None,
            "p95": samples[ceil(0.95 * len(samples)) - 1] if samples else None,
        }


if __name__ == "__main__":
    for summary in summarize(sys.stdin):
        print(json.dumps(summary))
