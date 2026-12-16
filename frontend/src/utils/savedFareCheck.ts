import type { SavedFlight } from "@/stores/savedFlights"
import { isFlightLeg, type FlightLeg } from "@/types/travelResult"
import { signalAuthExpired, accountHeaders } from "@/utils/authSession"
import { travelApiUrl } from "@/utils/travelApi"

type FareCheck =
  | { status: "matched"; fare: number; checkedAt: string }
  | { status: "unconfirmed"; checkedAt: string }

const airport = /^[A-Z]{3}$/
const date = /^\d{4}-\d{2}-\d{2}$/

export function hasDifferentSavedAirports(flight: SavedFlight) {
  return !!(
    (flight.outbound.departure_airport &&
      flight.outbound.departure_airport !== flight.origin) ||
    (flight.outbound.arrival_airport &&
      flight.outbound.arrival_airport !== flight.destination) ||
    (flight.returned?.departure_airport &&
      flight.returned.departure_airport !== flight.destination) ||
    (flight.returned?.arrival_airport &&
      flight.returned.arrival_airport !== flight.origin)
  )
}

export function fareCheckUnavailableReason(flight: SavedFlight) {
  if (
    !airport.test(flight.origin) ||
    !airport.test(flight.destination) ||
    !date.test(flight.departureDate) ||
    (flight.returned ? !date.test(flight.returnDate) : !!flight.returnDate)
  )
    return "Fare check requires the saved airports and travel dates."

  if (hasDifferentSavedAirports(flight))
    return "Fare check requires a single airport pair for the itinerary."

  if (flight.children && !flight.childrenAges)
    return "Fare check requires the ages of all children in the saved party."
  if (!flight.priceScope)
    return "Fare check requires a known price basis for the saved quote."
  return null
}

function schedule(value: string) {
  return value.trim().replace(/(?<=\d{4}-\d{2}-\d{2})T/, " ")
}

function matchesLeg(
  saved: FlightLeg,
  current: FlightLeg,
  departureAirport: string,
  arrivalAirport: string,
) {
  const savedConnections = saved.connections ?? []
  const currentConnections = current.connections ?? []
  const savedNumbers = saved.flight_numbers ?? []
  return (
    current.departure_airport ===
      (saved.departure_airport || departureAirport) &&
    current.arrival_airport === (saved.arrival_airport || arrivalAirport) &&
    saved.airline.trim().toLowerCase() ===
      current.airline.trim().toLowerCase() &&
    schedule(saved.departure_time) === schedule(current.departure_time) &&
    schedule(saved.arrival_time) === schedule(current.arrival_time) &&
    saved.stops === current.stops &&
    (!savedNumbers.length ||
      (savedNumbers.length === current.flight_numbers?.length &&
        savedNumbers.every(
          (number, index) => number === current.flight_numbers?.[index],
        ))) &&
    savedConnections.length === saved.stops &&
    currentConnections.length === current.stops &&
    savedConnections.every(
      ({ airport }, index) => airport === currentConnections[index].airport,
    )
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isFareCard(value: unknown): value is FlightLeg & {
  price_scope?: SavedFlight["priceScope"]
  total_usd: number | null
  return_flight: FlightLeg | null
} {
  return (
    isRecord(value) &&
    (value.price_scope == null ||
      value.price_scope === "per_traveler" ||
      value.price_scope === "requested_party") &&
    (value.total_usd === null ||
      (typeof value.total_usd === "number" &&
        Number.isFinite(value.total_usd) &&
        value.total_usd > 0)) &&
    (value.return_flight === null || isFlightLeg(value.return_flight)) &&
    isFlightLeg(value)
  )
}

export async function checkSavedFare(
  flight: SavedFlight,
  signal: AbortSignal,
): Promise<FareCheck> {
  const response = await fetch(`${travelApiUrl}/flights/recheck`, {
    method: "POST",
    credentials: "include",
    headers: { ...accountHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({
      origin: flight.origin,
      destination: flight.destination,
      departure_date: flight.departureDate,
      return_date: flight.returned ? flight.returnDate : null,
      adults: flight.adults,
      children: flight.children,
      children_ages: flight.childrenAges,
      outbound: flight.outbound,
      returned: flight.returned,
    }),
    signal,
  })
  if (response.status === 401 && !signal.aborted) signalAuthExpired()
  if (!response.ok)
    throw new Error(`Fare search returned HTTP ${response.status}.`)

  const payload: unknown = await response.json()
  if (
    !isRecord(payload) ||
    typeof payload.checked_at !== "string" ||
    !Number.isFinite(Date.parse(payload.checked_at)) ||
    !Array.isArray(payload.flights) ||
    !payload.flights.every(isFareCard)
  ) {
    throw new Error("Invalid fare search response.")
  }

  let fare: number | null = null
  for (const current of payload.flights) {
    if (
      flight.priceScope &&
      current.price_scope === flight.priceScope &&
      current.total_usd !== null &&
      matchesLeg(flight.outbound, current, flight.origin, flight.destination) &&
      (flight.returned
        ? current.return_flight &&
          matchesLeg(
            flight.returned,
            current.return_flight,
            flight.destination,
            flight.origin,
          )
        : current.return_flight === null)
    ) {
      fare = Math.min(fare ?? current.total_usd, current.total_usd)
    }
  }
  return fare === null
    ? { status: "unconfirmed", checkedAt: payload.checked_at }
    : { status: "matched", fare, checkedAt: payload.checked_at }
}
