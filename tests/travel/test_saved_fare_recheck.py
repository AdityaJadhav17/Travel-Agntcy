from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agents.flight.agent import FlightSearchAgent
from agents.supervisors.travel import fare_recheck
from agents.supervisors.travel.graph import tools
from agents.travel import serpapi_tools as serp


def provider_flight(day, origin, destination, number, price, *, token=None):
    return {
        "price": price,
        "departure_token": token,
        "total_duration": 180,
        "flights": [{
            "airline": "Test Air",
            "flight_number": number,
            "departure_airport": {"id": origin, "time": f"{day} 08:00"},
            "arrival_airport": {"id": destination, "time": f"{day} 11:00"},
        }],
    }


def saved_leg(day, origin, destination, number):
    return {
        "airline": "Test Air",
        "departure_time": f"{day} 08:00",
        "arrival_time": f"{day} 11:00",
        "departure_airport": origin,
        "arrival_airport": destination,
        "stops": 0,
        "duration_minutes": None,
        "connections": [],
        "flight_numbers": [number],
    }


@pytest.fixture
def fare_client(monkeypatch):
    app = FastAPI()
    app.include_router(fare_recheck.router)
    agent = FlightSearchAgent()

    async def send(_card, message):
        return await agent.ainvoke(message)

    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "test-provider-key")
    monkeypatch.setattr(tools, "_send_a2a_message", send)
    with TestClient(app) as client:
        yield client


@pytest.fixture
def saved_request():
    departure = (date.today() + timedelta(days=30)).isoformat()
    returned = (date.today() + timedelta(days=35)).isoformat()
    return {
        "origin": "AAA", "destination": "BBB",
        "departure_date": departure, "return_date": returned,
        "outbound": saved_leg(departure, "AAA", "BBB", "TA 9"),
        "returned": saved_leg(returned, "BBB", "AAA", "TA 12"),
        "adults": 2, "children": 1, "children_ages": [8],
    }


@pytest.mark.parametrize("return_status", ["matched", "missing", "failed"])
def test_recheck_pins_the_saved_outbound_and_return(fare_client, saved_request, monkeypatch, return_status):
    departure, returned = saved_request["departure_date"], saved_request["return_date"]
    calls = []

    async def provider(params):
        calls.append(params.copy())
        if not params.get("departure_token"):
            return {"best_flights": [
                provider_flight(departure, "AAA", "BBB", f"TA {number}", 100 + number, token=f"t{number}")
                for number in (1, 2, 3, 9)
            ]}
        if return_status == "failed":
            raise serp.ProviderUnavailable("provider temporarily unavailable")
        options = [provider_flight(returned, "BBB", "AAA", "TA 11", 199)]
        if return_status == "matched":
            options.append(provider_flight(returned, "BBB", "AAA", "TA 12", 249))
        return {"best_flights": options}

    monkeypatch.setattr(serp, "_request_search", provider)
    response = fare_client.post("/flights/recheck", json=saved_request)
    assert [call.get("departure_token") for call in calls] == [None, "t9"]
    assert all(call["no_cache"] == "true" for call in calls)
    assert all((call["adults"], call["children"]) == (2, 1) for call in calls)
    if return_status == "failed":
        assert response.status_code == 503, response.text
        return
    assert response.status_code == 200, response.text
    assert response.json()["checked_at"]
    flights = response.json()["flights"]
    if return_status == "missing":
        assert flights == []
        return
    assert len(flights) == 1
    flight = flights[0]
    assert flight["flight_numbers"] == ["TA 9"]
    assert flight["return_flight"]["flight_numbers"] == ["TA 12"]
    assert flight["return_flight"]["departure_airport"] == "BBB"
    assert flight["total_usd"] == 249
    assert flight["price_scope"] == "requested_party"


def test_recheck_one_way_uses_the_same_outbound_without_return_lookup(fare_client, saved_request, monkeypatch):
    saved_request.update(return_date=None, returned=None)
    calls = []

    async def provider(params):
        calls.append(params.copy())
        departure = saved_request["departure_date"]
        return {"best_flights": [
            provider_flight(departure, "AAA", "BBB", "TA 1", 100),
            provider_flight(departure, "AAA", "BBB", "TA 9", 150),
        ]}

    monkeypatch.setattr(serp, "_request_search", provider)
    response = fare_client.post("/flights/recheck", json=saved_request)
    assert response.status_code == 200, response.text
    assert len(calls) == 1
    assert "return_date" not in calls[0]
    flight, = response.json()["flights"]
    assert flight["flight_numbers"] == ["TA 9"]
    assert flight["total_usd"] == 150
    assert flight["return_flight"] is None


def test_invalid_saved_itineraries_rejected_before_provider(fare_client, saved_request, monkeypatch):
    from unittest.mock import AsyncMock

    search = AsyncMock()
    monkeypatch.setattr(fare_recheck, "get_flights_via_a2a", search)
    for change in [
        {"departure_date": str(date.today() - timedelta(days=1))},
        {"returned": None},
        {"return_date": str(date.today())},
        {"outbound": {**saved_request["outbound"], "departure_airport": "BBB"}},
        {"outbound": {**saved_request["outbound"], "arrival_time": ""}},
    ]:
        assert fare_client.post("/flights/recheck", json={**saved_request, **change}).status_code == 422
    search.assert_not_awaited()


def test_return_lookup_keeps_failed_option_and_survives_preview_callback_errors(monkeypatch, saved_request):
    import asyncio
    from unittest.mock import Mock
    from agents.travel.flight_timing import FlightTiming, LocalWindow

    day, end = saved_request["departure_date"], saved_request["return_date"]
    out = provider_flight(day, "AAA", "BBB", "TA 1", 150, token="one")
    back = provider_flight(end, "BBB", "AAA", "TA 2", 250)
    assert serp._parse_flight({**out, "return_flights": back["flights"]})["return_flight"]["airline"] == "Test Air"

    async def provider(params):
        if params.get("departure_token") == "two":
            raise serp.ProviderUnavailable("offline")
        if params.get("departure_token"):
            return {"best_flights": [back]}
        return {"best_flights": [out, {**out, "departure_token": "two"}]}

    monkeypatch.setattr(serp, "_request_provider", provider)
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    outbound = Mock(side_effect=RuntimeError)
    verified = Mock(side_effect=RuntimeError)
    timing = FlightTiming(compare_departures="outbound", outbound_departure=LocalWindow(start="07:00", end="09:00"),
                          outbound_departure_fallback=LocalWindow(start="10:00", end="12:00"))
    results = asyncio.run(serp.search_flights("AAA", "BBB", day, end, flight_timing=timing,
                                             on_outbound_preview=outbound, on_verified_preview=verified))
    outbound.assert_called_once()
    verified.assert_called_once()
    assert len(results) == 2 and all(item["return_lookup_incomplete"] for item in results)


def test_recheck_no_matching_outbound_skips_return_lookup(fare_client, saved_request, monkeypatch):
    from unittest.mock import AsyncMock

    provider = AsyncMock(return_value={"best_flights": []})
    monkeypatch.setattr(serp, "_request_search", provider)
    response = fare_client.post("/flights/recheck", json=saved_request)
    assert response.status_code == 200 and response.json()["flights"] == []
    provider.assert_awaited_once()


def test_unverified_or_missing_return_never_publishes_a_preview(monkeypatch, saved_request):
    import asyncio
    from unittest.mock import AsyncMock, Mock

    day, end = saved_request["departure_date"], saved_request["return_date"]
    out = provider_flight(day, "AAA", "BBB", "TA 1", 150, token="one")
    out["flights"] *= 22
    provider = AsyncMock(side_effect=[{"best_flights": [out]}, {"best_flights": []}])
    monkeypatch.setattr(serp, "_request_provider", provider)
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    outbound, verified = Mock(), Mock()
    results = asyncio.run(serp.search_flights("AAA", "BBB", day, end, on_outbound_preview=outbound,
                                             on_verified_preview=verified))
    assert not results[0].get("return_flight")
    outbound.assert_not_called()
    verified.assert_not_called()
