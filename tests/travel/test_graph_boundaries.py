"""Travel graph contracts at input, provider and streaming boundaries."""

import asyncio
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from langchain_core.messages import AIMessage, HumanMessage

from agents.supervisors.travel.graph import graph as module
from agents.supervisors.travel.graph.graph import TravelGraph, TravelSearchArgs
from agents.travel.flight_timing import FlightTiming

run = asyncio.run
START = str(date.today() + timedelta(days=30))
END = str(date.today() + timedelta(days=33))


@pytest.fixture
def graph():
    return TravelGraph()


def trip(**changes):
    return TravelSearchArgs(**{"origin": "DFW", "destination": "JFK", "start_date": START, "end_date": END, **changes})


def text(response):
    return response["messages"][-1].content


@pytest.mark.parametrize(("kind", "prompt"), [
    ("flight_only", "Origin"), ("full_trip", "Origin"), ("hotel_only", "city"), ("activity_only", "city"),
])
def test_missing_location_prompts(graph, kind, prompt):
    params = TravelSearchArgs(search_type=kind)
    assert graph._missing_details(params)
    method = getattr(graph, "_handle_" + kind + "_search")
    assert prompt.lower() in text(run(method(params))).lower()


def test_partial_dates_and_scope(graph):
    hotel = TravelSearchArgs(search_type="hotel_only", location="Seattle")
    assert "check-in" in graph._missing_details(hotel)
    assert "Check-out" in text(run(graph._handle_hotel_only_search(hotel)))
    assert "date" in text(run(graph._handle_flight_only_search(trip(start_date=None)))).lower()
    assert "past" in graph._validate_dates(trip(start_date="2000-01-01"))
    assert "before" in graph._validate_dates(trip(search_type="flight_only", end_date=START, start_date=END))
    assert "valid hotel" in graph._validate_dates(trip(hotel_check_in_date="Feb 31"))
    saved = trip(hotel_check_in_date=START, accommodation_type="hotel", private_room_required=True).model_dump()
    params = graph._apply_explicit_scope(trip(), "clear hotel dates and reset accommodation preference", saved)
    assert params.hotel_check_in_date is params.accommodation_type is params.private_room_required is None
    assert graph._apply_explicit_scope(trip(), "show two flights", {}).flight_result_count == 2
    assert graph._apply_explicit_scope(trip(), "only hotels", {}).search_type == "hotel_only"
    assert graph._apply_explicit_scope(trip(), "flights", {}).search_type == "flight_only"
    assert graph._apply_explicit_scope(trip(), "show 999 flights", {}).clarification_question


def test_activity_search_card_and_errors(graph, monkeypatch):
    activities = [dict(name="Museum", address="Central", rating=4.5, reviews=20, type="Art"), dict(name="Park")]
    search = AsyncMock(side_effect=[activities, [], RuntimeError("private")])
    monkeypatch.setattr(module, "get_activities_via_a2a", search)
    params = TravelSearchArgs(search_type="activity_only", location="Seattle", activity_result_count=4)
    assert graph._missing_details(params) is None
    result = run(graph._handle_activity_only_search(params))
    assert "Museum" in text(result) and "Park" in str(result["travel_result"])
    assert "couldn't find" in text(run(graph._handle_activity_only_search(params)))
    assert "unavailable" in text(run(graph._handle_activity_only_search(params)))


def test_empty_and_unavailable_searches(graph, monkeypatch):
    hotels = AsyncMock(side_effect=[[], RuntimeError("private")])
    flights = AsyncMock(side_effect=[RuntimeError("private"), [], [], []])
    monkeypatch.setattr(module, "get_hotels_via_a2a", hotels)
    monkeypatch.setattr(module, "get_flights_via_a2a", flights)
    assert "couldn't find" in text(run(graph._handle_hotel_only_search(trip())))
    assert "unavailable" in text(run(graph._handle_hotel_only_search(trip())))
    assert "unavailable" in text(run(graph._handle_flight_only_search(trip())))
    budget = trip(search_type="flight_only", budget_amount=10, budget_scope="quoted_total", budget_currency="USD")
    assert "budget" in text(run(graph._handle_flight_only_search(budget)))
    for day, timing, expected in [(START, None, "couldn't find"), ("invalid", FlightTiming(), "no priced flights")]:
        params = trip(is_one_way=True, start_date=day, end_date=None, flight_timing=timing)
        assert expected in text(run(graph._handle_full_trip_search(params)))


def test_display_missing_evidence_and_layovers(graph):
    params = trip(start_date="unknown", accommodation_type="hotel", is_one_way=True)
    hotel = dict(name="Lodge", overall_rating=4.5, location_rating=4, accommodation_status="unknown", price=90)
    message = graph._format_hotels_only([hotel], "Seattle", params)
    assert "4.5" in message and "not verified" in message
    quote = dict(airline="Air", price=300, stops=1, flights=[{"arrival_code": "ORD"}, {}])
    assert "ORD" in graph._format_flights_only([quote], params)
    assert graph._annotate_hotels([None, hotel], params)[0]["name"] == "Lodge"


def test_extraction_normalizes_city_and_airport_codes(graph, monkeypatch):
    model = Mock()
    model.with_structured_output.return_value.ainvoke = AsyncMock(return_value=trip(origin="Seattle", destination="jfk"))
    monkeypatch.setattr(module, "get_llm", Mock(return_value=model))
    extracted = run(graph._extract_travel_params("Seattle to JFK"))
    assert extracted.origin == "SEA" and extracted.destination == "JFK"
    assert graph._normalize_airport_codes(trip(origin="dfw", destination=None)).origin == "DFW"


def test_reflection_stops_on_repetition_or_missing_decision(graph, monkeypatch):
    model = Mock()
    decision = SimpleNamespace(should_continue=True, reason="more")
    model.with_structured_output.return_value.ainvoke = AsyncMock(side_effect=[decision, decision, None])
    model.ainvoke = AsyncMock(return_value=AIMessage(content=" "))
    monkeypatch.setattr(module, "get_llm", Mock(return_value=model))
    messages = [HumanMessage(content="Hi")]
    assert run(graph._reflection_node({"messages": messages}))["next_node"] == module.NodeStates.SUPERVISOR
    for _ in range(2):
        assert run(graph._reflection_node({"messages": messages * 3}))["next_node"] == module.END
    assert text(run(graph._general_response_node({"messages": messages}))).strip()


def test_empty_and_incomplete_graph_results(graph, monkeypatch):
    invoke = AsyncMock(side_effect=[{}, {"messages": [HumanMessage(content="hi")]}, {"messages": [AIMessage(content=" ")]}])
    monkeypatch.setattr(graph.graph, "ainvoke", invoke)
    with pytest.raises(ValueError):
        run(graph.serve(" "))
    for _ in range(2):
        with pytest.raises(RuntimeError):
            run(graph.serve("hi"))
    with pytest.raises(RuntimeError):
        run(graph.serve_conversation("hi", [], {}))


def test_stream_hides_reflection_and_repeated_text(graph, monkeypatch):
    async def events(*args, **kwargs):
        yield {"event": "on_chain_start"}
        yield {"event": "on_chain_stream", "data": {}}
        yield {"event": "on_chain_stream", "data": {"chunk": {"messages": []}}}
        for name, messages in [(module.NodeStates.REFLECTION, [AIMessage(content="private")]),
                               ("search", [HumanMessage(content="hi"), AIMessage(content="first")]),
                               ("search", [AIMessage(content="first"), AIMessage(content="last")])]:
            yield {"event": "on_chain_stream", "name": name, "data": {"chunk": {"messages": messages}}}

    async def collect(prompt):
        return [chunk async for chunk in graph.streaming_serve(prompt)]

    monkeypatch.setattr(graph.graph, "astream_events", events)
    with pytest.raises(ValueError):
        run(collect(""))
    assert run(collect("hi")) == ["first", "last"]


def state(message, params=None, **extra):
    return {"messages": [HumanMessage(content=message)],
            "search_params": params.model_dump() if params else {}, **extra}


def test_followup_routing_and_model_failure(graph, monkeypatch):
    monkeypatch.setenv("TRAVEL_COMBINED_DECISION_ENABLED", "false")
    monkeypatch.setattr(module, "get_llm", Mock(side_effect=RuntimeError("unavailable")))
    for message, route in [("retry hotels", module.NodeStates.HOTEL_RETRY), ("change my hotel", module.NodeStates.HOTEL_CHANGE),
                           ("nearby airports", module.NodeStates.TRAVEL_SEARCH)]:
        assert run(graph._supervisor_node(state(message)))["next_node"] == route
    result = run(graph._supervisor_node(state("later", trip())))
    assert "local time" in result["combined_search_params"].clarification_question
    for saved in [{}, {"search_type": "flight_only", "adults": -1}]:
        result = run(graph._supervisor_node(state("retry flights", search_params=saved)))
        assert not result.get("retry_flights")


def test_search_validation_preserves_saved_state(graph, monkeypatch):
    assert "travel request" in text(run(graph._travel_search_node({"messages": []})))
    for bad, question in [({"flight_timing": {"return_departure": {}}}, "local time"),
                          ({"flight_result_count": 0}, "How many flight")]:
        with pytest.raises(ValueError) as error:
            trip(**bad)
        monkeypatch.setattr(graph, "_extract_travel_params", AsyncMock(side_effect=error.value))
        assert question in text(run(graph._travel_search_node(state("tickets"))))
    monkeypatch.setattr(graph, "_extract_travel_params", AsyncMock(side_effect=RuntimeError()))
    assert "rephrase" in text(run(graph._travel_search_node(state("tickets", search_params={"adults": 0}))))
    assert "past" in text(run(graph._travel_search_node(state("trip", combined_search_params=trip(start_date="2000-01-01")))))
    saved = trip(is_one_way=True, flight_timing=FlightTiming(compare_departures="return"))
    result = run(graph._travel_search_node(state("trip", saved, combined_search_params=trip(is_one_way=True))))
    assert "one-way" in text(result)
    search = AsyncMock(return_value=[])
    monkeypatch.setattr(module, "get_flights_via_a2a", search)
    run(graph._travel_search_node(state("retry flights", combined_search_params=trip(), retry_flights=True)))
    search.assert_awaited_once()
    assert search.call_args.kwargs["party"].search_type == "flight_only"


def test_date_comparison_requires_complete_dates_and_timing(graph, monkeypatch):
    from agents.travel.flight_timing import simple_timing_edit

    for params, expected in [(trip(start_date=None), "valid dates"), (trip(origin=None), "origin"),
                             (trip(start_date="2000-01-01", end_date="2000-01-02"), "past")]:
        assert expected in text(run(graph._compare_dates_node(state("compare dates", params))))
    pending = simple_timing_edit("after 8", FlightTiming())
    params = trip(is_one_way=True, pending_flight_clock=pending, clarification_question=pending.question())
    extract = AsyncMock(side_effect=[trip(), trip(clarification_question="Which time?"), RuntimeError(), trip(flight_timing=FlightTiming(compare_departures="return"))])
    monkeypatch.setattr(graph, "_extract_travel_params", extract)
    for expected in ["local flight time", "Which time?", "local flight time", "one-way"]:
        assert expected in text(run(graph._compare_dates_node(state("compare morning departures", params))))
        params.clarification_question = ""


def test_date_comparison_rejects_wrong_return_and_prefers_requested_time(graph, monkeypatch):
    from agents.travel.flight_timing import LocalWindow

    timing = FlightTiming(outbound_departure=LocalWindow(start="08:00", end="10:00"),
                          outbound_departure_fallback=LocalWindow(start="12:00", end="14:00"))
    params = trip(flight_timing=timing)

    async def fares(origin, destination, day, end, **kwargs):
        outbound = dict(departure_code=origin, arrival_code=destination, departure_time=day+" 09:00",
                        arrival_time=day+" 11:00", price=200, airline="Air", currency="USD", stops=0)
        if day != START:
            return [outbound]
        outbound["return_flight"] = dict(departure_code=destination, arrival_code=origin, departure_time=end+" 10:00",
                                         arrival_time=end+" 12:00", airline="Air", stops=0)
        return [outbound, dict(outbound, departure_time=day+" 13:00", price=100)]

    monkeypatch.setattr(module, "get_flights_via_a2a", fares)
    result = run(graph._compare_dates_node(state("compare", params)))
    assert "200" in text(result)
    monkeypatch.setattr(module, "get_flights_via_a2a", AsyncMock(return_value=[]))
    assert "couldn't verify" in text(run(graph._compare_dates_node(state("compare", params))))


def test_nearby_airports_with_no_results_and_provider_failures(graph, monkeypatch):
    params = trip()
    monkeypatch.setattr(module, "nearby_arrivals", lambda code: [])
    request = state("nearby airports", combined_search_params=params)
    assert "no other" in text(run(graph._travel_search_node(request)))
    assert params.search_type == "flight_only"
    alternate = module.NearbyAirport(module.airport_catalog()["LGA"], 10)
    monkeypatch.setattr(module, "nearby_arrivals", lambda code: [alternate])
    search = AsyncMock(side_effect=[TimeoutError(), [{}]])
    monkeypatch.setattr(module, "get_flights_via_a2a", search)
    assert "couldn't verify" in text(run(graph._handle_nearby_airport_search(params)))


def test_hotel_conflict_and_trip_failure(graph, monkeypatch):
    hotel = dict(name="Hostel", property_type="hostel", accommodation_evidence_source="provider")
    monkeypatch.setattr(module, "get_hotels_via_a2a", AsyncMock(return_value=[hotel]))
    assert "conflict" in text(run(graph._handle_hotel_only_search(trip(accommodation_type="hotel"))))
    monkeypatch.setattr(module, "get_flights_via_a2a", AsyncMock(side_effect=TimeoutError()))
    assert "could not finish" in text(run(graph._handle_full_trip_search(trip())))
    timing = FlightTiming(compare_departures="outbound")
    assert "did not confirm" in graph._flight_timing_notice(trip(flight_timing=timing), [{}])


def test_incomplete_itinerary_prompts_for_each_missing_field(graph):
    for field in ("origin", "destination", "start_date", "end_date"):
        params = trip(**{field: None})
        if field == "end_date":
            assert "return" in graph._missing_details(params)
        else:
            assert "need" in text(run(graph._handle_full_trip_search(params)))
        if field in ("origin", "destination"):
            assert "need" in text(run(graph._handle_flight_only_search(params)))
        if field in ("start_date", "end_date"):
            params.search_type = "hotel_only"
            assert "Date" in text(run(graph._handle_hotel_only_search(params)))
    assert graph._missing_details(trip(search_type="hotel_only")) is None


def test_activity_dispatch_and_budgeted_hotel_search(graph, monkeypatch):
    monkeypatch.setattr(module, "get_activities_via_a2a", AsyncMock(return_value=[{"name": "Market"}]))
    params = trip(search_type="activity_only", activity_result_count=1)
    result = run(graph._travel_search_node(state("activities", combined_search_params=params)))
    assert "Market" in text(result)
    hotel = dict(name="Inn", currency="USD", price=80, total_price=240)
    monkeypatch.setattr(module, "get_hotels_via_a2a", AsyncMock(return_value=[hotel]))
    params = trip(search_type="hotel_only", budget_scope="quoted_total", budget_currency="USD", budget_amount=300,
                  hotel_result_count=1)
    assert "Inn" in text(run(graph._handle_hotel_only_search(params)))
    params.budget_amount = None
    assert "Inn" in text(run(graph._handle_hotel_only_search(params)))


def test_layover_without_confirmed_airport_is_omitted(graph):
    for legs in [[], [{}, {}]]:
        flights = [dict(airline="Air", stops=1, price=150, flights=legs)]
        assert "Layover" not in graph._format_flights_only(flights, trip(is_one_way=True))


def test_intent_timeout_uses_search_fallback(graph, monkeypatch):
    from langchain_core.runnables import RunnableLambda

    async def unavailable(prompt):
        raise TimeoutError()

    monkeypatch.setenv("TRAVEL_COMBINED_DECISION_ENABLED", "false")
    graph.supervisor_llm = RunnableLambda(unavailable)
    result = run(graph._supervisor_node(state("find flights to Seattle")))
    assert result["next_node"] == module.NodeStates.TRAVEL_SEARCH
