import { formatTripDates } from "@/types/tripContext"
import HotelResults from "./HotelResults"
import { usd } from "@/utils/flightDisplay"
import ResultTools from "./ResultTools"
import { memo, useState, type ReactNode } from "react"
import type { FlightCard, TravelResult } from "@/types/travelResult"
import FlightOptionCard, {
  FareBasis,
  FlightConnections,
  LegSchedule,
} from "./FlightOptionCard"
import {
  comparableFare,
  flightOrders,
  formatDuration,
  formatFare,
  formatFlightSchedule,
} from "@/utils/flightDisplay"
import { flightSearchUrl } from "@/utils/flightSearchUrl"
import { SaveFlightButton } from "./SavedFlights"

function flightPriceBasis(
  result: TravelResult,
  flight: TravelResult["flights"][number] | undefined,
  fare = flight?.total_usd,
) {
  if (!flight || flight.total_usd !== fare) return undefined
  if (flight.price_scope === "per_traveler") return "Per traveler"
  if (flight.price_scope !== "requested_party") return undefined
  const party = result.children
    ? `${result.adults + result.children} travelers`
    : `${result.adults} adult${result.adults === 1 ? "" : "s"}`
  return `Total for ${party}`
}

function ComparisonSchedule({
  flight,
  periodLegs,
}: {
  flight: TravelResult["flights"][number]
  periodLegs: TravelResult["departure_period_legs"]
}) {
  return (
    <>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <LegSchedule
          label="Outbound"
          leg={flight}
          showAirline
          showPeriod={periodLegs?.includes("outbound")}
        />
        {flight.return_flight && (
          <LegSchedule
            label="Return"
            leg={flight.return_flight}
            showAirline={flight.return_flight.airline !== flight.airline}
            showPeriod={periodLegs?.includes("return")}
          />
        )}
      </div>
      <FlightConnections leg={flight} returned={flight.return_flight} />
    </>
  )
}

function flightTradeoff(result: TravelResult, flights: FlightCard[]) {
  if (result.kind !== "flight_only") return null
  const oneWay = result.is_one_way
  const comparable = flights
    .flatMap((flight) => {
      const fare = comparableFare(flight, oneWay)
      return fare === null ? [] : [{ flight, fare }]
    })
    .sort((left, right) => left.fare - right.fare)
  const cheapest = comparable[0]
  if (!cheapest) return null

  const nonstopBothWays = (flight: TravelResult["flights"][number]) =>
    flight.stops === 0 && (oneWay || flight.return_flight?.stops === 0)
  const isTradeoff = (flight: TravelResult["flights"][number]) =>
    (!nonstopBothWays(cheapest.flight) && nonstopBothWays(flight)) ||
    (cheapest.flight.stops > 0 && flight.stops === 0)
  const better = comparable.find(({ flight }) => isTradeoff(flight))
  if (!better || better.fare - cheapest.fare < 0.005) return null

  const label = oneWay
    ? "Nonstop"
    : nonstopBothWays(better.flight)
      ? "Nonstop both ways"
      : "Nonstop outbound"
  return {
    id: better.flight.id,
    text: `${label} for ${formatFare(better.fare - cheapest.fare)} more than the lowest fare`,
  }
}

function arrivalDifference(
  flight: FlightCard,
  flights: FlightCard[],
  result: TravelResult,
) {
  const arrival = formatFlightSchedule(flight.arrival_time)
  const airport = flight.arrival_airport ?? result.destination_airport
  if (
    !airport ||
    flight.total_usd === null ||
    !flight.price_scope ||
    arrival.dayStamp === null ||
    arrival.minutes === null
  )
    return
  const arrivalMinute = arrival.dayStamp / 60_000 + arrival.minutes
  const returned = flight.return_flight
  const candidates = flights.flatMap((other) => {
    if (
      other.id === flight.id ||
      other.total_usd !== flight.total_usd ||
      other.price_scope !== flight.price_scope ||
      (other.arrival_airport ?? result.destination_airport) !== airport
    )
      return []
    const later = formatFlightSchedule(other.arrival_time)
    if (later.dayStamp === null || later.minutes === null) return []
    const minutes = later.dayStamp / 60_000 + later.minutes - arrivalMinute
    if (minutes <= 0) return []
    const otherReturn = other.return_flight
    const sameReturnTimes =
      returned &&
      otherReturn &&
      returned.departure_time === otherReturn.departure_time &&
      returned.arrival_time === otherReturn.arrival_time &&
      (returned.arrival_airport ?? result.origin_airport) ===
        (otherReturn.arrival_airport ?? result.origin_airport)
    return [{ minutes, sameReturnTimes }]
  })
  const comparison =
    candidates.find(({ sameReturnTimes }) => sameReturnTimes) ?? candidates[0]
  if (!comparison) return
  return `Same fare · Outbound arrives ${formatDuration(comparison.minutes)} earlier${comparison.sameReturnTimes ? " · Same return times" : ""}`
}

const FlightOptions = memo(function FlightOptions({
  result,
  interactive,
  saveFlights,
  onRetryFlights,
}: {
  result: TravelResult
  interactive: boolean
  saveFlights: boolean
  onRetryFlights?: () => void
}) {
  const [sort, setSort] = useState("original")
  const [nonstopOnly, setNonstopOnly] = useState(false)
  const oneWay = result.is_one_way
  const complete = oneWay
    ? result.flights
    : result.flights.filter((flight) => comparableFare(flight, false) !== null)
  const legacyIncomplete = oneWay
    ? []
    : result.flights.filter((flight) => comparableFare(flight, false) === null)
  const incomplete = [...(result.incomplete_flights ?? []), ...legacyIncomplete]
  const incompleteCount =
    (result.incomplete_flight_count ?? result.incomplete_flights?.length ?? 0) +
    legacyIncomplete.length
  const needsRecovery =
    result.kind === "flight_only" &&
    !oneWay &&
    complete.length === 0 &&
    incompleteCount > 0
  const searchUrl = needsRecovery
    ? flightSearchUrl({
        origin: result.origin_airport || result.origin,
        destination: result.destination_airport || result.destination,
        departureDate: result.start_date,
        returnDate: result.end_date,
        adults: result.adults,
        children: result.children,
      })
    : null
  const orders = flightOrders(
    complete,
    oneWay,
    result.destination_airport ||
      (/^[A-Z]{3}$/.test(result.destination) ? result.destination : null),
  )
  const order = orders.find((item) => item.value === sort) ?? orders[0]
  const comparablePrices = orders.some((item) => item.value === "fare")
  const tradeoff = comparablePrices ? flightTradeoff(result, complete) : null
  const nonstopFlights = order.flights.filter(
    (flight) =>
      flight.stops === 0 && (oneWay || flight.return_flight?.stops === 0),
  )
  const visibleFlights = nonstopOnly ? nonstopFlights : order.flights
  const lowestFare = Math.min(
    ...visibleFlights.map(
      (flight) => comparableFare(flight, oneWay) ?? Infinity,
    ),
  )
  const hasHigherFare =
    comparablePrices &&
    visibleFlights.some((flight) => {
      const fare = comparableFare(flight, oneWay)
      return fare !== null && fare > lowestFare
    })

  return (
    <div className="space-y-2">
      {result.kind !== "flight_only" && (
        <h3 className="font-semibold text-travel-text">Flights</h3>
      )}
      {needsRecovery && (
        <div className="space-y-1 rounded-xl border border-travel-border bg-travel-surface p-3 text-sm">
          <h3 className="font-semibold text-travel-text">
            No complete round-trip quotes · {incompleteCount} incomplete{" "}
            {incompleteCount === 1 ? "quote" : "quotes"}
          </h3>
          <p className="text-travel-muted">
            The flight provider returned{" "}
            {incompleteCount === 1 ? "an option" : "options"} missing return
            details or a round-trip fare.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {onRetryFlights && (
              <button
                type="button"
                className="min-h-10 rounded-md border border-travel-control px-2.5 py-1 font-medium text-travel-text hover:bg-travel-selected focus-visible:outline-2 focus-visible:outline-travel-accent"
                onClick={onRetryFlights}
              >
                Retry flights
              </button>
            )}
            {searchUrl && (
              <a
                className="inline-flex min-h-10 items-center font-medium text-travel-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-travel-accent"
                href={searchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search on Google Flights
              </a>
            )}
          </div>
        </div>
      )}
      {!needsRecovery && incompleteCount > 0 && (
        <p className="text-sm text-travel-muted">
          {complete.length
            ? `${complete.length} complete round-trip ${complete.length === 1 ? "quote" : "quotes"}`
            : "No complete round-trip quotes"}
          {" · "}
          {incompleteCount} incomplete{" "}
          {incompleteCount === 1 ? "quote" : "quotes"}
        </p>
      )}
      {interactive && complete.length > 1 && (
        <div
          role="group"
          aria-label="Compare returned flights"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-travel-text max-[380px]:text-xs sm:gap-x-4"
        >
          {orders.length > 1 && (
            <label className="flex min-h-11 items-center gap-2">
              <span className="sr-only sm:not-sr-only">Sort by</span>
              <select
                className="min-h-11 cursor-pointer rounded-xl border border-travel-control bg-travel-surface px-1 py-2 text-travel-text focus-visible:outline-2 focus-visible:outline-travel-accent max-[360px]:px-0 sm:px-2"
                onChange={(event) => setSort(event.currentTarget.value)}
                value={order.value}
              >
                {orders.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex min-h-11 cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={nonstopOnly}
              onChange={(event) => setNonstopOnly(event.currentTarget.checked)}
              className="h-4 w-4 accent-travel-accent focus-visible:outline-2 focus-visible:outline-travel-accent"
            />
            {oneWay ? "Nonstop only" : "Nonstop both ways"} (
            {nonstopFlights.length})
          </label>
          {visibleFlights.length > 0 && (
            <span
              aria-live="polite"
              className="ml-auto text-sm text-travel-muted max-sm:sr-only"
            >
              {visibleFlights.length}{" "}
              {visibleFlights.length === 1 ? "option" : "options"}
            </span>
          )}
        </div>
      )}
      {!visibleFlights.length && nonstopOnly && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="status" className="text-travel-muted">
            {oneWay
              ? `All ${complete.length} flights have a stop.`
              : `All ${complete.length} confirmed round trips have a stop on at least one leg.`}
          </p>
          <button
            type="button"
            onClick={() => setNonstopOnly(false)}
            className="font-medium text-travel-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-travel-accent"
          >
            Show flights with stops
          </button>
        </div>
      )}
      {visibleFlights.map((flight) => (
        <FlightOptionCard
          key={flight.id}
          leg={flight}
          periodLegs={result.departure_period_legs}
          lowest={
            hasHigherFare && comparableFare(flight, oneWay) === lowestFare
          }
          difference={
            arrivalDifference(flight, visibleFlights, result) ??
            (!nonstopOnly && flight.id === tradeoff?.id
              ? tradeoff.text
              : undefined)
          }
          extraFare={
            hasHigherFare &&
            flight.price_scope &&
            flight.total_usd !== null &&
            flight.total_usd - lowestFare >= 0.005 &&
            (nonstopOnly || tradeoff?.id !== flight.id)
              ? flight.total_usd - lowestFare
              : undefined
          }
          quote={{
            state: "complete",
            fare: flight.total_usd,
            oneWay,
            returned: flight.return_flight,
            priceBasis: flightPriceBasis(result, flight),
          }}
          actions={
            saveFlights && <SaveFlightButton result={result} flight={flight} />
          }
        />
      ))}
      {incompleteCount > 0 && (
        <details className="rounded-xl border border-travel-border bg-travel-surface p-3 text-sm text-travel-muted">
          <summary className="w-fit cursor-pointer font-medium text-travel-text focus-visible:outline-2 focus-visible:outline-travel-accent">
            Review incomplete round-trip{" "}
            {incompleteCount === 1 ? "quote" : "quotes"}
          </summary>
          <p className="mt-2">
            These options are missing return details or a round-trip fare.
          </p>
          {incompleteCount > incomplete.length && incomplete.length > 0 && (
            <p>
              Showing {incomplete.length} of {incompleteCount}.
            </p>
          )}
          <div className="mt-2 space-y-2">
            {incomplete.map((flight) => (
              <FlightOptionCard
                key={flight.id}
                leg={flight}
                quote={{
                  state: "complete",
                  fare: null,
                  oneWay: false,
                  returned: flight.return_flight,
                }}
                periodLegs={result.departure_period_legs}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  )
})

export default function StructuredTravelResultCard({
  result,
  allowFlightControls = false,
  headerAction,
  turn,
  onRetryHotels,
  responseDetails,
  saveFlights = false,
  onRetryFlights,
}: {
  result: TravelResult
  allowFlightControls?: boolean
  headerAction?: ReactNode
  turn?: number
  onRetryHotels?: () => void
  responseDetails?: ReactNode
  saveFlights?: boolean
  onRetryFlights?: () => void
}) {
  const isFlightOnly = result.kind === "flight_only"
  const route = [
    result.origin_city || result.origin,
    result.destination_city || result.destination,
  ]
    .filter(Boolean)
    .join(" → ")
  const codes = [
    result.origin_airport ||
      (/^[A-Z]{3}$/.test(result.origin) && result.origin),
    result.destination_airport ||
      (/^[A-Z]{3}$/.test(result.destination) && result.destination),
  ]
    .filter(Boolean)
    .join(" → ")
  const heading = {
    full_trip: "Your trip",
    flight_only: route || "Flights",
    hotel_only: "Hotels",
    activity_only: "Things to do",
    airport_comparison: "Nearby arrival airports",
    date_comparison: "Nearby travel dates",
  }[result.kind]
  const dates = formatTripDates(result.start_date, result.end_date)
  const party = `${result.adults} adult${result.adults === 1 ? "" : "s"}${result.children > 0 ? `, ${result.children} ${result.children === 1 ? "child" : "children"}` : ""}`
  const flightMetadata = [
    codes !== route && codes,
    dates,
    party,
    result.is_one_way ? "One-way" : "Round trip",
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <section
      aria-label={`Travel results · ${turn ? "Message " + turn : "Preview " + heading} · ${route || heading}`}
      className="space-y-2 sm:space-y-4"
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-1">
          <h2
            data-trip-result-heading
            className="text-xl font-semibold tracking-tight wrap-anywhere text-travel-text sm:text-4xl"
          >
            {heading}
          </h2>
          <div className="flex items-center">
            {allowFlightControls && <ResultTools result={result} />}
            {headerAction}
          </div>
        </div>
        {isFlightOnly ? (
          <p className="text-sm text-travel-muted">{flightMetadata}</p>
        ) : (
          <>
            <p className="text-sm text-travel-muted">
              {[result.origin, result.destination].filter(Boolean).join(" → ")}
              {dates && ` · ${dates}`}
            </p>
            <p className="text-sm text-travel-muted">
              {party}
              {(result.kind === "hotel_only" || result.kind === "full_trip") &&
                ` · ${result.rooms} room${result.rooms === 1 ? "" : "s"}`}
            </p>
          </>
        )}
        {result.kind === "full_trip" && result.total_usd !== null && (
          <div
            data-trip-total
            className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-travel-accent-soft px-4 py-3 text-travel-text"
          >
            <div>
              <p className="text-base font-semibold">Flights + hotel</p>
              <p className="text-sm">
                Full stay · {result.adults + result.children}{" "}
                {result.adults + result.children === 1
                  ? "traveler"
                  : "travelers"}
              </p>
            </div>
            <p className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
              <span className="sr-only">Quoted flight + full hotel stay: </span>
              {usd(result.total_usd)}
            </p>
          </div>
        )}
      </header>
      {responseDetails}
      {result.notice && (
        <p className="rounded-xl border border-travel-border bg-travel-surface px-3 py-2 text-sm text-travel-text">
          {result.notice}
        </p>
      )}
      {onRetryHotels && (
        <button
          type="button"
          onClick={onRetryHotels}
          className="min-h-11 rounded-lg bg-travel-accent px-4 text-sm font-semibold text-travel-on-accent hover:bg-travel-accent-hover"
        >
          Retry hotels
        </button>
      )}
      {(result.flights.length > 0 ||
        (result.incomplete_flights?.length ?? 0) > 0) && (
        <FlightOptions
          result={result}
          interactive={allowFlightControls && result.kind === "flight_only"}
          saveFlights={saveFlights}
          onRetryFlights={onRetryFlights}
        />
      )}
      {result.kind === "airport_comparison" && (
        <div className="space-y-2">
          <div>
            <p className="text-sm text-travel-text">
              Requested airport: {result.requested_airport} · Current airfare:{" "}
              {usd(result.requested_fare_usd ?? null)}
            </p>
            {typeof result.requested_fare_usd === "number" && (
              <FareBasis
                basis={flightPriceBasis(
                  result,
                  result.airport_alternatives?.find(
                    (option) =>
                      option.arrival_airport === result.requested_airport,
                  )?.flight,
                  result.requested_fare_usd,
                )}
              />
            )}
          </div>
          {result.airport_alternatives?.map((option) => (
            <article
              key={option.arrival_airport}
              className="rounded-xl border border-travel-border bg-travel-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold text-travel-text">
                  {option.arrival_airport} · {option.municipality}
                </h3>
                <div className="text-right">
                  <p className="font-semibold text-travel-text tabular-nums">
                    {usd(option.fare_usd)} airfare
                  </p>
                  <FareBasis
                    basis={flightPriceBasis(
                      result,
                      option.flight,
                      option.fare_usd,
                    )}
                  />
                </div>
              </div>
              <p className="text-sm text-travel-muted">{option.airport_name}</p>
              <p className="mt-1 text-sm text-travel-text">
                {option.driving_miles !== null
                  ? `${option.driving_miles} driving miles · about ${option.driving_minutes} minutes to ${result.destination}`
                  : `${option.straight_line_miles} straight-line miles to ${result.requested_airport} airport; driving distance unavailable`}
              </p>
              {option.savings_usd !== null && option.savings_usd > 0 && (
                <p className="text-sm text-travel-text">
                  {usd(option.savings_usd)} lower airfare than{" "}
                  {result.requested_airport}
                </p>
              )}
              <ComparisonSchedule
                flight={option.flight}
                periodLegs={result.departure_period_legs}
              />
              {saveFlights && (
                <SaveFlightButton
                  result={result}
                  flight={option.flight}
                  destination={option.arrival_airport}
                  fare={option.fare_usd}
                />
              )}
            </article>
          ))}
        </div>
      )}
      {result.kind === "date_comparison" && (
        <div className="space-y-2">
          <div>
            <p className="text-sm text-travel-text">
              Original date: {result.start_date} · Fresh airfare:{" "}
              {usd(result.base_fare_usd ?? null)}
            </p>
            {typeof result.base_fare_usd === "number" && (
              <FareBasis
                basis={flightPriceBasis(
                  result,
                  result.date_alternatives?.find(
                    (option) => option.departure_date === result.start_date,
                  )?.flight,
                  result.base_fare_usd,
                )}
              />
            )}
          </div>
          {result.date_alternatives?.map((option) => (
            <article
              key={option.departure_date + option.return_date}
              className="rounded-xl border border-travel-border bg-travel-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold text-travel-text">
                  {option.departure_date}
                  {option.return_date && " to " + option.return_date}
                </h3>
                <div className="text-right">
                  <p className="font-semibold text-travel-text tabular-nums">
                    {usd(option.fare_usd)} airfare
                  </p>
                  <FareBasis
                    basis={flightPriceBasis(
                      result,
                      option.flight,
                      option.fare_usd,
                    )}
                  />
                </div>
              </div>
              <ComparisonSchedule
                flight={option.flight}
                periodLegs={result.departure_period_legs}
              />
              {saveFlights && (
                <SaveFlightButton
                  result={result}
                  flight={option.flight}
                  fare={option.fare_usd}
                  departureDate={option.departure_date}
                  returnDate={option.return_date}
                />
              )}
              {option.savings_usd !== null && option.savings_usd > 0 && (
                <p className="mt-1 text-sm text-travel-text">
                  {usd(option.savings_usd)} lower airfare than the original date
                </p>
              )}
            </article>
          ))}
        </div>
      )}
      {result.hotels.length > 0 && (
        <HotelResults result={result} interactive={allowFlightControls} />
      )}
      {result.activities.length > 0 && (
        <div className="space-y-2">
          {result.kind !== "activity_only" && (
            <h3 className="font-semibold text-travel-text">Things to do</h3>
          )}
          {result.activities.map((activity) => (
            <article
              key={activity.id}
              className="rounded-xl border border-travel-border bg-travel-surface p-3 text-sm text-travel-text"
            >
              <span className="font-semibold text-travel-text">
                {activity.name}
              </span>
              {activity.type && ` · ${activity.type}`}
              {activity.rating !== null && ` · ${activity.rating}/5`}
            </article>
          ))}
        </div>
      )}
      {result.kind === "flight_only" && (
        <p className="text-xs text-travel-muted">
          Check the final airfare, baggage fees, and fare rules before booking.
        </p>
      )}
      {result.hotels.length > 0 && (
        <p className="text-xs text-travel-muted">
          Confirm room occupancy and property fees before booking.
        </p>
      )}
    </section>
  )
}
