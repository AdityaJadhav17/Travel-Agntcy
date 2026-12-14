"""Bounds and incomplete provider evidence in search results."""

from types import SimpleNamespace

import pytest

from agents.supervisors.travel.graph import nearby_airports as airports
from agents.supervisors.travel.graph.presentation_selection import explicit_requested_count, select_for_presentation
from agents.supervisors.travel.graph.travel_results import _optional_text
from agents.travel.lodging import assess_accommodation, assess_timing
from agents.travel.party import TravelParty


def test_nearby_fills_capacity_with_small_airports_and_respects_low_limits(monkeypatch):
    catalog = {code: airports.Airport(code, code, "", "US", "", "small_airport", 0, i/10)
               for i, code in enumerate(["AAA", "BBB", "CCC", "DDD", "EEE"])}
    monkeypatch.setattr(airports, "airport_catalog", lambda: catalog)
    assert [a.airport.code for a in airports.nearby_arrivals("AAA")] == ["BBB", "CCC", "DDD", "EEE"]
    assert len(airports.nearby_arrivals("AAA", limit=1)) == 1
    assert airports.nearby_arrivals("AAA", radius_miles=1) == []


def test_object_options_keep_anonymous_results_and_deduplicate_named_results():
    first, second = SimpleNamespace(name="Inn"), SimpleNamespace(title="Lodge")
    anonymous = object()
    selected, _ = select_for_presentation([first, SimpleNamespace(name=" INN "), second, anonymous])
    assert selected == [first, second, anonymous]
    assert explicit_requested_count("9"*5000 + " flights", "flight") == (None, True)
    assert _optional_text("Not supplied") is None


@pytest.mark.parametrize(("kind", "status"), [
    ("hostel", "matched"), ("apartment", "contradicted"), ("", "unknown"),
])
def test_hostel_with_no_privacy_requirement(kind, status):
    result = assess_accommodation({"property_type": kind, "accommodation_evidence_source": "provider"}, "hostel", False)
    assert result["status"] == status
    assert "private_room_not_required" in result["reasons"]


def test_arrival_exactly_at_closing_and_missing_arrival():
    hotel = {"check_in_date": "2030-01-01", "check_out_date": "2030-01-03", "check_in_end_time": "20:00"}
    assert assess_timing({}, hotel)["timing_status"] == "needs_confirmation"
    result = assess_timing({"arrival_time": "2030-01-01 18:00"}, hotel, gap_hours=2)
    assert result["timing_reason_codes"] == ["arrival_within_provider_checkin_window"]
    assert TravelParty(adults=2).hotel_parameters() == {"adults": 2, "children": 0}
