"""Deterministic HTTP substitute for SerpAPI, only in the isolated CI stack."""

from datetime import date
from threading import Event
import os
import time

from fastapi import FastAPI, Request, HTTPException

app = FastAPI()
# Optional fixed network delay for isolated load tests, never set by request input.
search_delay = int(os.getenv("FIXTURE_PROVIDER_DELAY_MS", "0")) / 1000
transient_queries = set()
request_counts = {"google_flights": 0, "google_hotels": 0, "other": 0}
preview_return_gate = Event()
preview_return_gate.set()


@app.post("/__eval/preview-return/{action}")
def configure_preview_gate(action: str):
    if action == "hold":
        preview_return_gate.clear()
    elif action == "release":
        preview_return_gate.set()
    else:
        raise HTTPException(404)
    return {"released": preview_return_gate.is_set()}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/__eval/metrics")
def eval_metrics():
    return {"provider_calls": dict(request_counts)}


@app.get("/search")
def search(request: Request):
    if search_delay:
        time.sleep(search_delay)
    params = request.query_params
    engine = params.get("engine")
    request_counts[engine if engine in request_counts else "other"] += 1
    if "failure" in params.get("q", "").lower():
        raise HTTPException(503, "Test provider unavailable")
    if engine == "google_hotels":
        query = params.get("q", "").lower()
        if query.startswith("transient-") and query not in transient_queries:
            transient_queries.add(query)
            raise HTTPException(503, "Test hotel provider temporarily unavailable")
        if query.startswith("slow-"):
            time.sleep(3)
    if engine == "google_flights":
        adults, children = int(params["adults"]), int(params["children"])
        token = params.get("departure_token")
        inbound = bool(token)
        origin, destination = params["departure_id"], params["arrival_id"]
        if inbound and (destination == "JFK" or token == "fixture-slow") and not preview_return_gate.wait(timeout=10):
            raise HTTPException(504, "Fixture return gate was never released")
        day = params["return_date"] if inbound else params["outbound_date"]
        if inbound:
            origin, destination = destination, origin
        flight = {
            "airline": "Fixture Air",
            "departure_airport": {"id": origin, "time": f"{day} 10:00"},
            "arrival_airport": {"id": destination, "time": f"{day} 13:00"},
        }
        fare = {"SBP": 529, "SMX": 420, "SBA": 390, "BFL": 460,
                "MRY": 450, "FAT": 470, "BUR": 350, "LAX": 300}.get(params["arrival_id"], 240)
        option = {"price": fare * adults + children * 150, "departure_token": "fixture-outbound",
                  "total_duration": 180, "flights": [flight]}
        if origin == "SEA" and destination == "ORD" and params["type"] == "2":
            return {"other_flights": [
                {**option, "price": price, "flights": [{
                    **flight,
                    "departure_airport": {"id": origin, "time": f"{day} {departure}"},
                    "arrival_airport": {"id": destination, "time": f"{day} {arrival}"},
                }]}
                for departure, arrival, price in (("08:00", "13:00", 150), ("15:00", "20:00", 180), ("19:00", "23:55", 210))
            ]}
        if params["arrival_id"] == "ORD":
            if not inbound:
                later = {**flight, "departure_airport": {**flight["departure_airport"], "time": f"{day} 14:00"},
                         "arrival_airport": {**flight["arrival_airport"], "time": f"{day} 17:00"}}
                return {"best_flights": [
                    {**option, "departure_token": "fixture-slow"},
                    {**option, "price": fare + 10, "departure_token": "fixture-fast", "flights": [later]},
                ]}
            option["price"] = 200 if token == "fixture-slow" else 275
        return {"best_flights": [option]}
    if engine == "google_maps_directions":
        latitude = float(params["start_coords"].split(",")[0])
        miles = 105 if latitude < 35 else 145
        return {"directions": [{"travel_mode": "Driving", "distance": round(miles * 1609.344),
                                "duration": miles * 90}]}
    if engine == "google_hotels":
        adults, children = int(params["adults"]), int(params["children"])
        ages = params.get("children_ages", "").split(",") if children else []
        if len(ages) != children or any(not 1 <= int(age) <= 17 for age in ages):
            raise HTTPException(400, "Missing or invalid child ages")
        nights = (date.fromisoformat(params["check_out_date"]) - date.fromisoformat(params["check_in_date"])).days
        nightly = 100 + (adults - 1) * 30 + children * 20
        return {"properties": [{
            "name": "Fixture Central Hotel", "overall_rating": 4.6,
            "check_in_time": "3:00 PM", "check_out_time": "11:00 AM",
            "rate_per_night": {"extracted_lowest": nightly},
            "total_rate": {"extracted_lowest": nights * nightly},
        }, {
            "name": "Fixture Riverside Hotel", "overall_rating": 4.4,
            "check_in_time": "3:00 PM", "check_out_time": "11:00 AM",
            "rate_per_night": {"extracted_lowest": nightly + 25},
            "total_rate": {"extracted_lowest": nights * (nightly + 25)},
        }]}
    if "count city" in params.get("q", "").lower():
        return {"local_results": [
            {"title": f"Count City Activity {index}", "rating": 4.8 - index / 10, "reviews": 100 + index, "type": "Museum"}
            for index in range(1, 6)
        ]}
    return {"local_results": [{"title": "Fixture City Museum", "rating": 4.8, "reviews": 123, "type": "Museum"}]}
