"""Explicitly billable, fixed synthetic prompts. No travel provider calls."""
import argparse
import asyncio
import json
import logging
import os
import time
from datetime import date, timedelta


def cases():
    start = date.today() + timedelta(days=90)
    a, b = str(start), str(start + timedelta(days=5))
    dates = dict(start_date=a, end_date=b)
    suite = [
        ("roundtrip", f"Plan a trip from DFW to JFK {a} to {b} for two adults",
         dict(**dates, origin="DFW", destination="JFK", adults=2, search_type="full_trip")),
        ("one_way", f"Just a one-way flight SEA to ORD on {a}",
         dict(origin="SEA", destination="ORD", start_date=a, is_one_way=True, search_type="flight_only")),
        ("budget", f"Flights only from SFO to BOS {a} to {b}, max USD 600 total",
         dict(**dates, origin="SFO", destination="BOS", budget_amount=600, budget_currency="USD", search_type="flight_only")),
        ("rooms", f"Find hotels only in Chicago {a} to {b}, two adults, one room",
         dict(**dates, search_type="hotel_only", adults=2, rooms=1)),
        ("activities", "Suggest three activities in Lisbon", dict(search_type="activity_only", activity_result_count=3)),
        ("family", f"Plan a trip LAX to SEA {a} to {b}, two adults and one child age 7",
         dict(**dates, origin="LAX", destination="SEA", adults=2, children=1, children_ages=[7])),
        ("no_activities", f"Plan a trip BOS to MIA {a} to {b}, flights and hotel only, no activities",
         dict(**dates, origin="BOS", destination="MIA", search_type="full_trip", include_activities=False)),
        ("incomplete", "Find flights from JFK to LAX. I don't know my dates yet.",
         dict(search_type="flight_only", origin="JFK", destination="LAX", start_date=None, end_date=None)),
        ("capability", "Can you book a hotel for me or only compare prices?", None),
        ("advice", "What does a layover mean on a flight?", None),
        ("change", "Replace the hotel from my previous trip with a cheaper one.", None),
        ("explain", "Why did you choose that flight for my last trip?", None),
    ]


    routes = [
        ("BOS", "LAX", "Los Angeles"), ("JFK", "SFO", "San Francisco"),
        ("SEA", "DEN", "Denver"), ("MIA", "ORD", "Chicago"),
        ("DFW", "LAS", "Las Vegas"), ("LAX", "HNL", "Honolulu"),
        ("SFO", "JFK", "New York"), ("ATL", "SEA", "Seattle"),
    ]
    advice = [
        "What is a red-eye?", "How do hotel star ratings work?",
        "What's the difference between basic economy and economy?", "How does jet lag work?",
        "What does refundable mean?", "How do I read a boarding pass?",
        "What is an open jaw ticket?", "What does half board mean?",
    ]
    changes = [
        "Swap my previous flight for an earlier departure.", "Explain option two from the last search.",
        "Add a night to the trip we just planned.", "Keep that hotel and drop the tours.",
        "Can you clarify why the last itinerary costs so much?", "Use the second hotel instead.",
        "Remove that connection from the previous plan.", "Change my last booking to business class.",
    ]
    for i, (src, dst, city) in enumerate(routes):
        day = start + timedelta(days=11 * i)
        a, b = str(day), str(day + timedelta(days=i + 2))
        span = dict(start_date=a, end_date=b)
        route = dict(origin=src, destination=dst)
        n, cap = i % 4 + 1, 500 + i * 125
        leg = f"{src} to {dst}"
        for label, prompt, expected in [
            ("trip", f"Plan the whole trip {leg}, {a} through {b}, party of {n} adults.",
             dict(**span, **route, search_type="full_trip", adults=n)),
            ("single", f"One way airfare only: {src} -> {dst}, {a}, {n} adults.",
             dict(**route, search_type="flight_only", start_date=a, is_one_way=True, adults=n)),
            ("return", f"Round trip flights only, leave {src} on {a} for {dst}, back {b}.",
             dict(**span, **route, search_type="flight_only", is_one_way=False)),
            ("limit", f"Just flights {leg} {a} - {b}. Total budget USD {cap}.",
             dict(**span, **route, search_type="flight_only", budget_amount=cap, budget_currency="USD")),
            ("stay", f"Only need accommodation in {city}. Two rooms for four adults from {a} until {b}.",
             dict(**span, search_type="hotel_only", rooms=2, adults=4)),
            ("things", f"List {n} things to do in {city}. No flights or hotels.",
             dict(search_type="activity_only", activity_result_count=n)),
            ("child", f"Plan our vacation {leg} {a} to {b} for 2 adults and a child aged {i+3}.",
             dict(**span, **route, adults=2, children=1, children_ages=[i+3])),
            ("pair", f"Flights and lodging {leg} from {a} to {b}. Skip sightseeing.",
             dict(**span, **route, search_type="full_trip", include_activities=False)),
            ("undated", f"Looking for flights {leg}, dates undecided.",
             dict(**route, search_type="flight_only", start_date=None, end_date=None)),
            ("info", advice[i], None), ("followup", changes[i], None),
        ]:
            suite.append((f"{label}_{i}", prompt, expected))
    return suite


async def main():
    logging.disable(logging.CRITICAL)
    os.environ.update(TRACING_ENABLED="false", LANGSMITH_TRACING="false", LANGCHAIN_TRACING_V2="false",
                      LITELLM_LOCAL_MODEL_COST_MAP="True")
    from agents.supervisors.travel.graph.graph import TravelGraph
    from langchain_core.callbacks.usage import get_usage_metadata_callback
    from langchain_core.messages import HumanMessage

    graph = TravelGraph()

    async def evaluate(label, text, expected):
        context = graph._extraction_context({"messages": [HumanMessage(content=text)]}, text)
        started = time.perf_counter()
        row = {"case": label, "expected_intent": "fallback" if expected is None else "travel_search"}
        try:
            with get_usage_metadata_callback() as usage:
                decision = await asyncio.wait_for(graph._classify_and_extract(context), 25)
            row["intent"] = decision.intent
            row["usage"] = [dict(input=u["input_tokens"], output=u["output_tokens"])
                            for u in usage.usage_metadata.values()]
            if expected is None:
                row["passed"] = decision.intent == "fallback" and decision.params is None
            else:
                params = decision.params.model_dump() if decision.params else {}
                row["mismatches"] = [key for key, value in expected.items() if params.get(key) != value]
                row["passed"] = decision.intent == "travel_search" and bool(params) and not row["mismatches"]
        except Exception as exc:
            row.update(error=type(exc).__name__, passed=False)
        row["ms"] = round(1000 * (time.perf_counter() - started), 1)
        print(json.dumps(row), flush=True)
        return row

    suite = cases()
    passed = 0
    for i in range(0, len(suite), 2):
        batch = await asyncio.gather(*(evaluate(*case) for case in suite[i:i + 2]))
        passed += sum(row["passed"] for row in batch)
        if any("error" in row for row in batch):
            break
    if passed != len(suite):
        raise SystemExit(f"Only {passed}/{len(suite)} cases passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", required=True, action="store_true", help="Use up to 100 model invocations")
    parser.parse_args()
    asyncio.run(main())
