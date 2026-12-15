"""Read service logs from stdin and optionally estimate spend with operator-supplied USD rates."""
import argparse
import json
import math
import re
import sys
from collections import Counter, defaultdict

ROLES = ("default", "intent", "extraction", "reflection")
PROVIDER = {"outbound_search", "return_lookup", "hotel_search", "activity_search", "provider_search"}


def estimate(lines, rates):
    calls = Counter()
    usage = defaultdict(Counter)
    for line in lines:
        match = re.search(r"travel_(usage|timing) (\{.*\})\s*$", line)
        if not match:
            continue
        try:
            row = json.loads(match[2])
        except ValueError:
            continue
        if match[1] == "timing":
            stage = row.get("stage")
            if stage in PROVIDER and row.get("category") == "provider":
                calls["provider_attempts"] += 1
                if row.get("outcome") != "success":
                    calls["provider_unsuccessful"] += 1
            elif stage in ("provider_cache_hit", "provider_cache_join", "return_deadline"):
                calls[stage] += 1
        elif row.get("role") in ROLES:
            totals = usage[row["role"]]
            totals["calls"] += 1
            if row.get("outcome") != "success":
                totals["missing_usage"] += 1
                continue
            cached = row.get("cached_tokens", 0)
            totals["uncached_input"] += row["input_tokens"] - cached
            totals["cached_input"] += cached
            totals["output"] += row["output_tokens"]

    def rate(key, amount):
        value = rates.get(key)
        if value is None:
            if amount:
                missing.add(key)
            return 0
        if not math.isfinite(value) or value < 0:
            raise ValueError(f"Invalid rate for {key}")
        return value * amount

    missing = set()
    cost = rate("provider_per_attempt", calls["provider_attempts"])
    for role, stats in usage.items():
        for field in ("uncached_input", "cached_input", "output"):
            cost += rate(f"{role}_{field}_per_million", stats[field]) / 1_000_000
    complete = not missing and not any(r["missing_usage"] for r in usage.values())
    return dict(events=dict(calls), models=dict(usage), missing_rates=sorted(missing),
                estimated_usd=round(cost, 8) if complete and (calls or usage) else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rates", type=argparse.FileType("r", encoding="utf8"))
    args = parser.parse_args()
    print(json.dumps(estimate(sys.stdin, json.load(args.rates) if args.rates else {}), indent=2))
