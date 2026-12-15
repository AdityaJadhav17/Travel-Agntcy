"""Join fixture-only timing records without adding overlapping stage durations."""

import json
from collections import defaultdict
from math import ceil
from pathlib import Path
from statistics import median


def read(name):
    for line in (
        Path(".runtime", "perf-" + name + ".jsonl")
        .read_text(encoding="utf-8-sig")
        .splitlines()
    ):
        yield json.loads(line)


def main():
    stages = defaultdict(lambda: defaultdict(list))
    for event in read("stages"):
        if "stage" in event:
            stages[event["request_id"]][event["stage"]].append(event["duration_ms"])
        elif event["outcome"] == "completed":
            stages[event["request_id"]]["request"].append(event["duration_ms"])
    grouped = defaultdict(list)
    for row in read("api"):
        spans = stages[row["id"]]
        assert not row.get("error") and spans.get("request")
        row["extract"] = sum(spans["parameter_extraction"])
        row["combined"] = sum(spans["combined_travel_decision"])
        row["model_calls"] = sum(len(spans[key]) for key in (
            "combined_travel_decision", "intent_classification", "parameter_extraction"
        ))
        for key in ("conversation_queue", "conversation_load", "conversation_save", "plan_matching"):
            if spans[key]:
                row[key] = sum(spans[key])
        row["cache_hits"] = len(spans["provider_cache_hit"])
        row["cache_joins"] = len(spans["provider_cache_join"])
        row["a2a"] = sum(spans["a2a_round_trip"])
        row["agent_calls"] = len(spans["a2a_round_trip"])
        row["provider_calls"] = len(spans["provider_queue"])
        row["max_queue"] = max(spans["provider_queue"], default=0)
        row["provider"] = sum(
            sum(spans[s])
            for s in (
                "activity_search",
                "hotel_search",
                "outbound_search",
                "return_lookup",
                "provider_search",
            )
        )
        row["non_model"] = (
            row["ms"] - row["extract"] - row["combined"] - sum(spans["intent_classification"])
        )
        grouped[row["case"]].append(row)
    if Path(".runtime/perf-secondary.jsonl").exists():
        for row in read("secondary"):
            grouped[row["case"]].append(row)
    for case, rows in grouped.items():
        values = sorted(r["ms"] for r in rows)
        stats = {
            k: round(median(r[k] for r in rows), 3)
            for k in (
                "first",
                "preview",
                "cache_hits",
                "cache_joins",
                "card",
                "ms",
                "extract",
                "combined",
                "model_calls",
                "conversation_queue",
                "conversation_load",
                "conversation_save",
                "plan_matching",
                "non_model",
                "agent_calls",
                "a2a",
                "provider_calls",
                "provider",
                "max_queue",
            )
            if all(k in r for r in rows)
        }
        print(case, len(rows), "p95", values[ceil(0.95 * len(rows)) - 1], stats)


if __name__ == "__main__":
    main()
