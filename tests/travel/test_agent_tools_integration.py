"""Test the actual message envelope and parsing with an in-memory A2A client."""

import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from agents.supervisors.travel.graph import shared, tools


@pytest.fixture
def factory(monkeypatch):
    factory = Mock()
    factory.create_client = AsyncMock()
    monkeypatch.setattr(shared, "_factory", factory)
    monkeypatch.setattr(tools, "_transport", None)
    return factory


def test_missing_factory_or_transport(factory, monkeypatch):
    factory.create_transport.return_value = None
    with pytest.raises(tools.A2AAgentError, match="Transport"):
        asyncio.run(tools._send_a2a_message(tools.FLIGHT_AGENT_CARD, "test"))
    monkeypatch.setattr(shared, "_factory", None)
    assert tools._get_transport() is None
    with pytest.raises(tools.A2AAgentError, match="Factory"):
        asyncio.run(tools._send_a2a_message(tools.FLIGHT_AGENT_CARD, "test"))


def test_activity_message_roundtrip_and_transport_errors(factory):
    def response(part):
        return SimpleNamespace(root=SimpleNamespace(result=SimpleNamespace(parts=[SimpleNamespace(root=part)])))

    send = factory.create_client.return_value.send_message
    send.side_effect = [
        response(SimpleNamespace(text=' {"status":"success","activities":[{"name":"Library"}]} ')),
        response(SimpleNamespace(text="broken")), response(None), SimpleNamespace(root=None),
        SimpleNamespace(root=SimpleNamespace(error=SimpleNamespace(message="busy"))), TimeoutError("offline"),
    ]
    assert asyncio.run(tools.get_activities_via_a2a("New York")) == [{"name": "Library"}]
    assert "location:New_York" in send.call_args.args[0].params.message.parts[0].root.text
    for reason in ["invalid response", "without text", "Unknown response", "busy", "offline"]:
        with pytest.raises(tools.A2AAgentError, match=reason):
            asyncio.run(tools.get_activities_via_a2a("New York"))
    factory.create_transport.assert_called_once()


def test_invalid_and_unavailable_quote_responses(monkeypatch):
    failure = tools.A2AAgentError("offline")
    send = AsyncMock(side_effect=["bad", "bad", failure, failure])
    monkeypatch.setattr(tools, "_send_a2a_message", send)
    for message in ["invalid response", "offline"]:
        with pytest.raises(tools.A2AAgentError, match=message):
            asyncio.run(tools.get_flights_via_a2a("DFW", "JFK", "2030-01-01"))
        with pytest.raises(tools.A2AAgentError, match=message):
            asyncio.run(tools.get_hotels_via_a2a("NYC", "2030-01-01", "2030-01-03"))


def test_langchain_tool_contracts(monkeypatch):
    route = dict(origin="DFW", destination="JFK")
    start, end = "2030-01-01", "2030-01-03"
    flight = json.dumps(dict(status="success", flights=[dict(airline="Air", price=200, currency="USD",
                                                             arrival_time=start + " 14:00")]))
    hotel = json.dumps(dict(status="success", hotels=[dict(name="Inn", price=100, total_price=200,
                                                           currency="USD", overall_rating=4.8)]))
    send = AsyncMock(side_effect=[flight, hotel, flight, hotel, "bad", hotel, flight, "bad",
                                  flight, hotel.replace("USD", "EUR"), flight,
                                  json.dumps(dict(status="success", hotels=[dict(name="Inn", price=100, total_price=200,
                                      currency="USD", overall_rating=4.8, check_in_time="14:00")])), RuntimeError("offline")])
    monkeypatch.setattr(tools, "_send_a2a_message", send)
    assert asyncio.run(tools.search_flights_a2a.ainvoke(dict(**route, outbound_date=start, return_date=end))) == flight
    assert asyncio.run(tools.search_hotels_a2a.ainvoke(dict(location="NYC", check_in_date=start, check_out_date=end))) == hotel
    for expected in ["$400.00", "No flights", "No hotels", "Could not find", "$400.00", "offline"]:
        result = asyncio.run(tools.find_best_travel_plan.ainvoke(dict(**route, start_date=start, end_date=end)))
        assert expected in result
