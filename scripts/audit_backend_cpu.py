"""Offline CPU, SQLite and optional Rust kernel comparison. Use only fixture data."""

import argparse
import logging
import cProfile
import pstats
import tracemalloc
import ctypes as ct
import json
import math
import statistics
import tempfile
import time
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path

from agents.supervisors.travel.conversations import ConversationStore
from agents.supervisors.travel.graph.budgets import filter_quotes
from agents.supervisors.travel.graph.models import TravelSearchArgs
from agents.supervisors.travel.graph.nearby_airports import (
    airport_catalog,
    nearby_arrivals,
    straight_line_miles,
)
from agents.supervisors.travel.graph.travel_results import travel_result
from agents.travel.travel_logic import find_cheapest_plan


def measure(name, fn, repeats=10, samples=40):
    fn()
    data = []
    for _ in range(samples):
        start = time.perf_counter_ns()
        for _ in range(repeats):
            fn()
        data.append((time.perf_counter_ns() - start) / repeats / 1e6)
    print(
        json.dumps(
            dict(
                case=name,
                samples=samples,
                batch=repeats,
                median_ms=statistics.median(data),
                p95_ms=sorted(data)[math.ceil(0.95 * samples) - 1],
            )
        ),
        flush=True,
    )
    return statistics.median(data)


def airport_bench(library):
    started = time.perf_counter()
    catalog = airport_catalog()
    print(
        json.dumps(
            dict(
                catalog=len(catalog), catalog_ms=1000 * (time.perf_counter() - started)
            )
        )
    )
    country = [a for a in catalog.values() if a.country == "US"]
    codes = ["SBP", "JFK", "SFO", "ORD", "DFW", "SEA", "BOS", "LAX"]
    print(json.dumps(dict(us_airports=len(country))))
    n = len(country)
    lat = (ct.c_double * n)(*(a.latitude for a in country))
    lon = (ct.c_double * n)(*(a.longitude for a in country))
    out = (ct.c_double * n)()
    if library:
        kernel = ct.CDLL(str(library.resolve())).distances
        kernel.argtypes = [
            ct.c_double,
            ct.c_double,
            ct.POINTER(ct.c_double),
            ct.POINTER(ct.c_double),
            ct.POINTER(ct.c_double),
            ct.c_size_t,
        ]
        kernel.restype = None

    def candidates(code, method):
        target = catalog[code]
        if method == "rust":
            kernel(target.latitude, target.longitude, lat, lon, out, n)
            pairs = ((out[i], a.code) for i, a in enumerate(country) if a.code != code)
        else:
            pairs = (
                (straight_line_miles(target, a), a.code)
                for a in country
                if a.code != code
                and (method == "scan" or abs(a.latitude - target.latitude) <= 3)
            )
        return sorted((d, k) for d, k in pairs if d <= 200)

    for method in ["scan", "latitude"] + (["rust"] if library else []):
        for code in codes:
            reference = candidates(code, "scan")
            actual = candidates(code, method)
            assert [k for d, k in actual] == [k for d, k in reference]
            assert all(abs(d - e) < 1e-7 for (d, _), (e, _) in zip(reference, actual))
        measure("us_candidates_" + method, lambda: candidates("SBP", method))
    measure("production_nearby", lambda: nearby_arrivals("SBP"))
    cached = lru_cache(maxsize=128)(nearby_arrivals)
    measure("repeat_nearby_cache_hit", lambda: list(cached("SBP")), 1000)


def compute(check=False):
    start = date.today() + timedelta(days=80)
    end = start + timedelta(days=5)
    trip = TravelSearchArgs(
        origin="DFW",
        destination="JFK",
        destination_city="New York",
        start_date=str(start),
        end_date=str(end),
        budget_amount=950,
        budget_currency="USD",
        budget_scope="quoted_total",
    )
    flights = [
        dict(
            airline=f"Air {i}",
            price=220 + i,
            currency="USD",
            departure_time=f"{start} 10:00",
            arrival_time=f"{start} {12 + i % 7:02}:{i % 60:02}",
            stops=0,
            return_flight={
                "airline": "Air",
                "departure_time": f"{end} 10:00",
                "arrival_time": f"{end} 13:00",
                "stops": 0,
            },
        )
        for i in range(100)
    ]
    hotels = [
        dict(
            name=f"Hotel {i}",
            price=100 + i,
            currency="USD",
            overall_rating=4.6,
            location_rating=4.7,
            check_in_time=f"{2 + i % 3}:00 PM",
            check_out_time="11:00 AM",
        )
        for i in range(100)
    ]

    def pair(f, h):
        plan = find_cheapest_plan(
            flights[:f], hotels[:h], check_in_date=str(start), check_out_date=str(end)
        )
        assert plan and plan["selection"]["combinations_checked"] == f * h

    medians = {}
    for f, h in [(1, 1), (3, 20), (3, 100), (25, 100), (100, 100)]:
        medians[f, h] = measure(f"pairs_{f}x{h}", lambda: pair(f, h), 1, 20)
    if not check:
        with cProfile.Profile() as profile:
            for _ in range(10):
                pair(3, 100)
        pstats.Stats(profile).strip_dirs().sort_stats("cumulative").print_stats(14)
    peaks = {}
    for f, h in [(3, 20), (100, 100)]:
        tracemalloc.start()
        pair(f, h)
        peaks[f, h] = tracemalloc.get_traced_memory()[1]
        print(json.dumps(dict(pairs=f * h, peak_bytes=peaks[f, h])))
        tracemalloc.stop()
    if check:
        # Generous limits for shared runners. No network or database timing gates.
        for shape, limit in [((3, 100), 5), ((100, 100), 75)]:
            if medians[shape] > limit:
                raise SystemExit(f"Matching {shape} exceeded {limit} ms median")
        if peaks[100, 100] > 1_000_000:
            raise SystemExit("Matching 10,000 pairs exceeded 1 MB of traced allocations")
        return
    measure("hotel_budget_100", lambda: filter_quotes(hotels, "hotel", trip))
    measure("flight_budget_3", lambda: filter_quotes(flights[:3], "flight", trip), 100)

    def cards():
        return travel_result("full_trip", trip, flights=flights[:3], hotels=hotels[:20])

    measure("build_cards", cards)
    result = {
        "response": "x" * 1500,
        "trip_state": trip.model_dump(mode="json"),
        "travel_result": cards(),
    }
    measure("json_encode", lambda: json.dumps(result), 100)
    with tempfile.TemporaryDirectory() as tmp:
        store = ConversationStore(Path(tmp) / "test.db")

        def save():
            snapshot = store.load("test")
            store.save("test", snapshot, str(snapshot["revision"]), "fixture", result)

        for _ in range(20):
            save()
        measure("sqlite_load", lambda: store.load("test"), 1)
        measure("sqlite_load_save", save, 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kernel", type=Path)
    parser.add_argument("--check", action="store_true", help="Run offline CI matching budgets")
    args = parser.parse_args()
    logging.disable(logging.INFO)
    if not args.check:
        airport_bench(args.kernel)
    compute(args.check)
