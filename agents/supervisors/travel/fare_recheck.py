"""Check the latest provider quote for a saved itinerary without changing a chat."""
import asyncio
from datetime import date, datetime, timezone
from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import Field, ValidationError, model_validator

from agents.supervisors.travel.graph.graph import PROVIDER_TIMEOUT_SECONDS
from agents.supervisors.travel.graph.models import TravelSearchArgs
from agents.supervisors.travel.graph.tools import A2AAgentError, get_flights_via_a2a
from agents.supervisors.travel.graph.travel_results import ReturnFlightCard, flight_card
from agents.travel.flight_timing import FlightSearchTiming, OutboundSelection
from agents.travel.party import TravelParty

router = APIRouter()
Airport = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]


class SavedFareRequest(TravelParty):
    origin: Airport
    destination: Airport
    departure_date: date
    return_date: date | None = None
    outbound: ReturnFlightCard
    returned: ReturnFlightCard | None = None

    @model_validator(mode="after")
    def validate_itinerary(self):
        self.require_supported("flight_only")
        if self.departure_date < date.today():
            raise ValueError("The departure date has passed.")
        if self.origin == self.destination or bool(self.return_date) != bool(self.returned):
            raise ValueError("Provide a valid route and both return details for a round trip.")
        if self.return_date and self.return_date < self.departure_date:
            raise ValueError("Return date precedes departure.")
        return self


def _selection(leg, origin, destination, day):
    if ((leg.departure_airport and leg.departure_airport != origin)
            or (leg.arrival_airport and leg.arrival_airport != destination)
            or leg.departure_time[:10] != day):
        raise HTTPException(422, "Saved leg does not match the requested route and date.")
    try:
        return OutboundSelection(
            airline=leg.airline, departure_time=leg.departure_time, arrival_time=leg.arrival_time,
            departure_code=origin, arrival_code=destination, stops=leg.stops,
            duration_minutes=leg.duration_minutes or 0, flight_numbers=leg.flight_numbers,
        )
    except ValidationError as exc:
        raise HTTPException(422, "The saved flight has incomplete schedule details.") from exc


@router.post("/flights/recheck")
async def recheck_fare(request: SavedFareRequest):
    departure = request.departure_date.isoformat()
    end = request.return_date.isoformat() if request.return_date else None
    trip = TravelSearchArgs(
        **TravelParty.model_validate(request.model_dump()).model_dump(),
        search_type="flight_only", origin=request.origin, destination=request.destination,
        start_date=departure, end_date=end, is_one_way=end is None,
    )
    timing = FlightSearchTiming(
        refresh_saved_fare=True,
        pinned_outbound=_selection(request.outbound, request.origin, request.destination, departure),
        pinned_return=_selection(request.returned, request.destination, request.origin, end) if request.returned else None,
    )
    try:
        quotes = await asyncio.wait_for(get_flights_via_a2a(
            trip.origin, trip.destination, departure, end, trip.is_one_way, party=trip, flight_timing=timing,
        ), timeout=PROVIDER_TIMEOUT_SECONDS)
    except (A2AAgentError, TimeoutError) as exc:
        raise HTTPException(503, "The provider could not complete the fare check. Please try again.") from exc
    cards = [
        flight_card(quote, trip) for quote in quotes
        if timing.pinned_outbound.matches(quote) and (
            not timing.pinned_return or timing.pinned_return.matches(quote.get("return_flight") or {})
        )
    ]
    return {"checked_at": datetime.now(timezone.utc), "flights": cards}
