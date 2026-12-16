import { useState } from "react"
import type { FlightCard, FlightLeg, TravelResult } from "@/types/travelResult"
import {
  flightStops,
  formatFare,
  formatFlightSchedule,
  formatArrivalDate,
  formatDuration,
} from "@/utils/flightDisplay"
import { SaveFlightButton } from "./SavedFlights"

function Schedule({
  leg,
  fewerStops,
}: {
  leg: FlightLeg
  fewerStops: boolean
}) {
  const dep = formatFlightSchedule(leg.departure_time)
  const arr = formatFlightSchedule(leg.arrival_time)
  const date = formatArrivalDate(dep, arr)
  return (
    <>
      <p className="font-semibold tabular-nums">
        <span className="whitespace-nowrap">{dep.time}</span>{" "}
        <span className="whitespace-nowrap">→ {arr.time}</span>
      </p>
      <p>
        {[leg.departure_airport, leg.arrival_airport]
          .filter(Boolean)
          .join(" → ")}
      </p>
      <p>
        {dep.date}
        {date && <span className="block text-travel-warning">{date}</span>}
      </p>
      <p className={fewerStops ? "font-semibold text-travel-accent" : ""}>
        {flightStops(leg.stops)}
        {leg.duration_minutes
          ? " · " + formatDuration(leg.duration_minutes)
          : ""}
      </p>
      {leg.connections?.length ? (
        <p>Via {leg.connections.map((c) => c.airport).join(", ")}</p>
      ) : null}
    </>
  )
}

function comparisonSummary(
  chosen: FlightCard[],
  result: TravelResult,
  comparable: boolean,
  low: number,
  high: number,
) {
  if (chosen.length < 2)
    return "Choose " + (2 - chosen.length) + " more to compare."
  if (!comparable) return "Check the price basis before comparing these fares."
  const party = chosen[0].price_scope === "requested_party"
  const amount = formatFare(high - low)
  if (chosen.length === 2) {
    const airport = (f: FlightCard) =>
      f.arrival_airport ||
      result.destination_airport ||
      (/^[A-Z]{3}$/.test(result.destination) ? result.destination : null)
    const [a, b] = chosen
    const arrival = (f: FlightCard) => {
      const { dayStamp, minutes } = formatFlightSchedule(f.arrival_time)
      return dayStamp === null || minutes === null
        ? null
        : dayStamp / 60000 + minutes
    }
    const first = arrival(a),
      second = arrival(b)
    if (
      airport(a) &&
      airport(a) === airport(b) &&
      first !== null &&
      second !== null &&
      first !== second
    ) {
      const early = first < second ? a : b
      const name =
        a.airline === b.airline || !early.airline
          ? "The " +
            formatFlightSchedule(early.departure_time).time +
            " departure"
          : early.airline
      const change =
        low === high
          ? "at the same fare"
          : "and costs " +
            amount +
            (early.total_usd === low ? " less" : " more") +
            (party ? " for the party" : " per person")
      return (
        name +
        " arrives " +
        formatDuration(Math.abs(first - second)) +
        " earlier " +
        change +
        "."
      )
    }
  }
  if (low === high) return "These fares are the same."
  return (
    amount +
    " between the lowest and highest " +
    (party ? "party totals." : "per-person fares.")
  )
}

export default function FlightComparison({
  result,
  flights,
}: {
  result: TravelResult
  flights: FlightCard[]
}) {
  const [ids, setIds] = useState(() => flights.slice(0, 2).map((f) => f.id))
  const chosen = flights.filter((f) => ids.includes(f.id))
  const scope = chosen[0]?.price_scope
  const comparable =
    scope &&
    chosen.every((f) => f.price_scope === scope && f.total_usd !== null)
  const low = Math.min(...chosen.map((f) => f.total_usd ?? Infinity))
  const high = Math.max(...chosen.map((f) => f.total_usd ?? -Infinity))
  function bestStops(leg: FlightLeg, returning = false) {
    const counts = chosen.map((f) =>
      returning ? (f.return_flight?.stops ?? 0) : f.stops,
    )
    return leg.stops === Math.min(...counts) && Math.max(...counts) > leg.stops
  }
  const columns = {
    gridTemplateColumns: "repeat(" + chosen.length + ",minmax(7.75rem,1fr))",
  }
  return (
    <div className="space-y-3 pb-3 text-sm">
      <fieldset>
        <legend className="mb-1 text-travel-muted">
          Choose two or three flights
        </legend>
        <div className="max-h-[24dvh] overflow-auto">
          {flights.map((f, i) => (
            <label
              key={f.id}
              className="flex min-h-11 cursor-pointer items-center gap-2 border-b border-travel-border py-1 has-disabled:opacity-60"
            >
              <input
                className="size-4 shrink-0"
                type="checkbox"
                checked={ids.includes(f.id)}
                disabled={ids.length >= 3 && !ids.includes(f.id)}
                onChange={(e) =>
                  setIds(
                    e.target.checked
                      ? [...ids, f.id]
                      : ids.filter((id) => id !== f.id),
                  )
                }
              />
              <span>
                {i + 1}. {f.airline} ·{" "}
                {formatFlightSchedule(f.departure_time).time}
              </span>
              <span className="ml-auto font-medium">
                {f.total_usd === null ? "Unpriced" : formatFare(f.total_usd)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p role="status" className="text-travel-muted">
        {comparisonSummary(chosen, result, Boolean(comparable), low, high)}
      </p>
      {chosen.length === 3 && (
        <p className="text-xs text-travel-muted sm:hidden">
          Swipe across to see all three flights.
        </p>
      )}
      {chosen.length >= 2 && (
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Side-by-side flights"
        >
          <div className="grid gap-x-2" style={columns}>
            {chosen.map((f) => (
              <section
                key={f.id}
                className="row-span-5 grid grid-rows-subgrid rounded-xl bg-travel-raised px-2 text-xs wrap-anywhere sm:px-4 sm:text-sm"
              >
                <h3 className="pt-3 text-sm font-semibold">{f.airline}</h3>
                <div className="py-2">
                  <p className="text-lg font-semibold tabular-nums">
                    {f.total_usd === null
                      ? "Unpriced"
                      : formatFare(f.total_usd)}
                  </p>
                  {f.price_scope === "requested_party"
                    ? "Party total"
                    : f.price_scope === "per_traveler"
                      ? "Per traveler"
                      : "Basis unknown"}
                  {comparable && low !== high && f.total_usd !== null && (
                    <p className="font-medium text-travel-accent">
                      {f.total_usd === low
                        ? "Lowest fare"
                        : "+" + formatFare(f.total_usd - low)}
                    </p>
                  )}
                </div>
                <div className="border-t border-travel-border py-2">
                  <p className="text-travel-muted">Outbound</p>
                  <Schedule leg={f} fewerStops={bestStops(f)} />
                </div>
                <div>
                  {!result.is_one_way && f.return_flight && (
                    <div className="border-t border-travel-border py-2">
                      <p className="text-travel-muted">
                        Return{" "}
                        {f.return_flight.airline !== f.airline &&
                          " · " + f.return_flight.airline}
                      </p>
                      <Schedule
                        leg={f.return_flight}
                        fewerStops={bestStops(f.return_flight, true)}
                      />
                    </div>
                  )}
                </div>
                <div className="py-2 [&>button]:w-full [&>button]:bg-travel-surface [&>button]:px-1 [&>button]:aria-pressed:bg-travel-accent-soft">
                  <SaveFlightButton result={result} flight={f} />
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
