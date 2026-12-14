"""Exercise provider normalization, public hotel filters and ASGI failure paths."""

import asyncio
from datetime import datetime
from unittest.mock import AsyncMock

import httpx
import pytest

from agents.supervisors.travel.timing import TravelTimingMiddleware
from agents.travel import serpapi_tools as serp
from agents.travel.travel_logic import extract_arrival_datetime, filter_valid_hotels, find_cheapest_plan


def test_public_hotel_filter_handles_late_arrival_and_missing_dates():
    arrival = datetime(2030, 1, 3, 14)
    assert extract_arrival_datetime({}) is None
    assert extract_arrival_datetime({"arrival_time": "unknown"}) is None
    assert extract_arrival_datetime({"arrival_time": "2030-01-03T14:00"}) == arrival
    valid = [{"check_in_date": "bad", "check_in_time": "unknown"}, {"check_in_time": "4:00 PM"},
             {"check_in_date": "2030-01-02"}]
    excluded = [{"check_in_date": "2030-01-01"}, {"check_in_date": "2030-01-04"}]
    assert filter_valid_hotels(valid + excluded, arrival) == valid
    assert find_cheapest_plan([], valid) is None


@pytest.mark.parametrize(("error", "outcome"), [(asyncio.CancelledError, "cancelled"), (RuntimeError, "error")])
def test_asgi_failure_logged_and_propagated(error, outcome, caplog):
    caplog.set_level("INFO", logger="lungo.travel.timing")
    middleware = TravelTimingMiddleware(AsyncMock(side_effect=error))
    with pytest.raises(error):
        asyncio.run(middleware({"type": "http", "path": "/agent/prompt"}, None, None))
    assert f'"outcome":"{outcome}"' in caplog.text


def test_activity_provider_contract(monkeypatch):
    request = AsyncMock(side_effect=[
        {"local_results": [None, {"title": "Library", "rating": None, "reviews": None, "snippet": "Free"}]},
        {"error": "quota"}, httpx.ReadTimeout("timeout"),
    ])
    monkeypatch.setattr(serp, "_request_provider", request)
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "")
    with pytest.raises(ValueError, match="key"):
        asyncio.run(serp.search_activities("Boston"))
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    assert serp._parse_activity({"rating": 4, "reviews": 24})["reviews"] == 24
    results = asyncio.run(serp.search_activities("Boston"))
    assert len(results) == 1
    assert results[0]["name"] == "Library" and results[0]["description"] == "Free"
    assert results[0]["rating"] == results[0]["reviews"] == 0
    for reason in ["quota", "timeout"]:
        with pytest.raises(Exception, match=reason):
            asyncio.run(serp.search_activities("Boston"))


def test_local_clock_parsing_and_edit_boundaries():
    from agents.travel.flight_timing import FlightTiming, LocalWindow, local_minutes, simple_timing_edit

    for invalid in [None, "12:34oops"]:
        assert local_minutes(invalid) is None
    with pytest.raises(ValueError, match="distinct"):
        LocalWindow(start="08:00", end="08:00")
    current = FlightTiming()
    ambiguous = simple_timing_edit("after 8", current)
    assert ambiguous.resolve("later", current) is None
    assert ambiguous.resolve("19 pm", current) is None
    assert simple_timing_edit("between noon and noon", current) is None
    assert simple_timing_edit("after 35", current) is None
    assert "local time" in simple_timing_edit("later", current)
    updated = simple_timing_edit("return arrive between 21:00 and 3 am", current)
    assert "across midnight" in updated.window_summary()
    assert not simple_timing_edit("return anytime", updated).has_return_timing()
    assert updated.prefer_matching_flights([{}]) == [{}]
    overnight = FlightTiming(outbound_departure=updated.return_arrival,
                             outbound_departure_fallback=LocalWindow(start="06:00", end="10:00"))
    assert overnight.provider_filters()["outbound_times"] == "0,23"


def test_driving_route_requires_valid_evidence(monkeypatch):
    arrive = serp.driving_route_from_airport
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    assert asyncio.run(arrive(1, 2, "", "US")) is None
    request = AsyncMock(side_effect=[RuntimeError(), {}, {"directions": [None, {"travel_mode": "driving"}]}])
    monkeypatch.setattr(serp, "_request_provider", request)
    for _ in range(3):
        assert asyncio.run(arrive(1, 2, "Seattle", "US")) is None


def test_provider_transport_failure_types(monkeypatch):
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def transport():
        yield client

    client = AsyncMock()
    client.get.side_effect = [
        httpx.Response(429, request=httpx.Request("GET", "http://fixture")),
        httpx.ReadTimeout("private"), httpx.Response(200, json={"error": "private"},
                                                    request=httpx.Request("GET", "http://fixture")),
    ]
    monkeypatch.setattr(serp, "provider_http_client", transport)
    for error in [serp.ProviderUnavailable, serp.ProviderUnavailable, RuntimeError]:
        with pytest.raises(error) as exc:
            asyncio.run(serp._request_search({}))
        assert "private" not in str(exc.value)


@pytest.mark.parametrize(("search", "args"), [
    (serp.search_flights, ("DFW", "JFK", "2030-01-01")),
    (serp.search_hotels, ("Seattle", "2030-01-01", "2030-01-03")),
])
def test_missing_provider_key_and_failed_search(monkeypatch, search, args):
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "")
    with pytest.raises(ValueError, match="key"):
        asyncio.run(search(*args))
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    monkeypatch.setattr(serp, "_request_provider", AsyncMock(side_effect=[{"error": "quota"}, httpx.ReadTimeout("timeout")]))
    for message in ["quota", "timeout"]:
        with pytest.raises(Exception, match=message):
            asyncio.run(search(*args))


def test_parser_skips_malformed_results_and_preserves_location_rating():
    for parse in [serp._parse_flight, serp._parse_return_flight]:
        assert parse({}) is None
        assert parse({"flights": [None], "price": 100}) is None
    assert serp._parse_hotel({}, "2030-01-01", "2030-01-01") is None
    assert serp._parse_hotel({}, "bad", "bad") is None
    hotel = serp._parse_hotel({"rate_per_night": {"lowest": "$150"}, "overall_rating": None,
                               "ratings": [None, {"name": "Location", "rating": 4.8}]}, "2030-01-01")
    assert hotel["overall_rating"] == 0 and hotel["location_rating"] == 4.8


def test_verified_preview_requires_dates_route_and_finite_price():
    params = dict(departure_id="AAA", arrival_id="BBB", outbound_date="2030-01-01", return_date="2030-01-03")
    outbound = dict(airline="Air", departure_time="2030-01-01 09:00", arrival_time="11:00",
                    departure_code="AAA", arrival_code="BBB", stops=0)
    inbound = dict(outbound, departure_time="2030-01-03 09:00", departure_code="BBB", arrival_code="AAA", price=150)
    assert serp._verified_preview(outbound, inbound, params)["total_usd"] == 150
    for change in [dict(price=float("nan")), dict(arrival_code="XXX"), dict(departure_time="wrong"), dict(stops=21)]:
        assert serp._verified_preview(outbound, {**inbound, **change}, params) is None
    assert serp._verified_preview(inbound, inbound, params) is None


def test_missing_or_inconsistent_connection_evidence():
    legs = [{"arrival_airport": {"id": "JFK"}}, {"departure_airport": {"id": "JFK"}}]
    expected = [{"airport": "JFK", "duration_minutes": None}]
    assert serp._connections({}, legs) == expected
    assert serp._connections({"layovers": [{"id": "ORD", "duration": 40}]}, legs) == expected
    assert serp._connections({}, [{}, {}]) == []
    assert filter_valid_hotels([{}], datetime(2030, 1, 1, 8), gap_hours=1) == [{}]


def test_hotel_search_skips_unpriced_entries(monkeypatch):
    monkeypatch.setattr(serp, "SERPAPI_API_KEY", "fixture")
    properties = [{}, {"rate_per_night": {"lowest": 65}, "ratings": None},
                  {"rate_per_night": {"lowest": 90}, "ratings": [{"name": "Service"}]}]
    monkeypatch.setattr(serp, "_request_provider", AsyncMock(return_value={"properties": properties}))
    result = asyncio.run(serp.search_hotels("Boston", "2030-01-01", "2030-01-02"))
    assert [item["price"] for item in result] == [65, 90]
