import { Plane } from "lucide-react"
import type { ReactNode } from "react"
import type { FlightLeg, TravelResult } from "@/types/travelResult"
import {
  flightStops,
  formatArrivalDate,
  formatFare,
  formatDuration,
  formatFlightSchedule,
} from "@/utils/flightDisplay"

const scheduleColumns =
  "grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.78fr)] gap-x-1.5 @[32rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.75fr)] @[32rem]:gap-x-4"

export function LegSchedule({
  leg,
  label,
  showPeriod,
  showAirline,
  showLabel = true,
  compact = false,
}: {
  leg: FlightLeg
  label: "Outbound" | "Return"
  showPeriod?: boolean
  showAirline?: boolean
  showLabel?: boolean
  compact?: boolean
}) {
  const departure = formatFlightSchedule(leg.departure_time)
  const arrival = formatFlightSchedule(leg.arrival_time)
  const arrivalDate = formatArrivalDate(departure, arrival)
  const timingClass =
    "text-sm font-semibold text-travel-text @[32rem]:text-xl tracking-tight"
  const timingLabelClass = compact ? "sr-only" : "text-xs text-travel-muted"

  return (
    <div className={`min-w-0 gap-y-1.5 ${scheduleColumns}`}>
      {showLabel && (
        <div className="col-span-full flex flex-wrap items-baseline gap-x-2 text-xs">
          <p className="wrap-break-word text-travel-muted">
            <span className="font-medium">{label}</span>
            {compact &&
              leg.departure_airport &&
              leg.arrival_airport &&
              ` · ${leg.departure_airport} → ${leg.arrival_airport}`}
            {showAirline && leg.airline && ` · ${leg.airline}`}
            {showPeriod && departure.period && ` · ${departure.period}`}
          </p>
        </div>
      )}
      <div className="relative min-w-0 @[32rem]:pr-12 @[44rem]:pr-24">
        <div
          aria-hidden="true"
          className="absolute top-1/2 right-1 hidden w-10 -translate-y-1/2 items-center text-travel-accent @[32rem]:flex @[44rem]:w-20"
        >
          <span className="size-1.5 rounded-full border border-current" />
          <span className="grow border-t border-travel-control" />
          <Plane className="size-4 rotate-45 fill-current" />
        </div>
        <p className={timingLabelClass}>
          Departs{leg.departure_airport && " · " + leg.departure_airport}
        </p>
        <p className={`wrap-break-word tabular-nums ${timingClass}`}>
          {departure.time}
        </p>
        {departure.date && (
          <p className="text-xs text-travel-muted">{departure.date}</p>
        )}
      </div>
      <div className="min-w-0">
        <p className={timingLabelClass}>
          Arrives{leg.arrival_airport && " · " + leg.arrival_airport}
        </p>
        <p className={`wrap-break-word tabular-nums ${timingClass}`}>
          {arrival.time}
        </p>
        {arrivalDate && (
          <p
            className={
              arrivalDate !== departure.date &&
              departure.dayStamp !== null &&
              arrival.dayStamp !== null
                ? "text-xs font-medium text-travel-warning"
                : "text-xs text-travel-muted"
            }
          >
            {arrivalDate}
          </p>
        )}
      </div>
      <div className="min-w-0">
        <p className={timingLabelClass}>Stops</p>
        <p className="text-sm font-medium wrap-break-word text-travel-text @[32rem]:text-base @[32rem]:leading-7">
          {flightStops(leg.stops)}
        </p>
        {leg.duration_minutes && (
          <p className="text-xs text-travel-muted">
            {formatDuration(leg.duration_minutes)} total
          </p>
        )}
      </div>
    </div>
  )
}

export function FlightConnections({
  leg,
  returned,
}: {
  leg: FlightLeg
  returned?: FlightLeg | null
}) {
  if (!leg.connections?.length && !returned?.connections?.length) return null
  const legs = [
    { label: "Outbound", connections: leg.connections },
    { label: "Return", connections: returned?.connections },
  ]
  return (
    <details className="mt-2 text-xs text-travel-muted">
      <summary className="w-fit cursor-pointer focus-visible:outline-2 focus-visible:outline-travel-accent">
        Connection details
      </summary>
      <ul className="mt-1 space-y-1 pl-4">
        {legs.map(({ label, connections }) =>
          connections?.length ? (
            <li key={label}>
              {label} ·{" "}
              {connections
                .map(({ airport, duration_minutes }) =>
                  duration_minutes
                    ? `${airport} (${formatDuration(duration_minutes)})`
                    : airport,
                )
                .join(" · ")}
            </li>
          ) : null,
        )}
      </ul>
    </details>
  )
}

type Quote =
  | { state: "pending" }
  | {
      state: "complete"
      fare: number | null
      oneWay: boolean
      returned: FlightLeg | null
      priceBasis?: string
    }

export function FareBasis({
  basis,
  tripType,
}: {
  basis?: string
  tripType?: string
}) {
  return (
    <>
      {(tripType || basis) && (
        <p className="text-xs text-travel-muted">
          {[tripType, basis].filter(Boolean).join(" · ")}
        </p>
      )}
      {!basis && (
        <details className="text-xs text-travel-muted">
          <summary className="cursor-pointer underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-travel-accent">
            Fare details
          </summary>
          <p>Price basis unavailable</p>
        </details>
      )}
    </>
  )
}

export default function FlightOptionCard({
  leg,
  quote,
  periodLegs,
  difference,
  extraFare,
  lowest,
  actions,
}: {
  leg: FlightLeg
  quote: Quote
  periodLegs?: TravelResult["departure_period_legs"]
  difference?: string
  extraFare?: number
  lowest?: boolean
  actions?: ReactNode
}) {
  const fare = quote.state === "complete" ? quote.fare : null
  const outboundPeriod = periodLegs?.includes("outbound")
    ? formatFlightSchedule(leg.departure_time).period
    : null
  return (
    <article
      className={`travel-offer @container rounded-2xl border bg-travel-surface px-3.5 py-3 sm:p-5 ${lowest ? "border-travel-accent/60" : "border-travel-border"}`}
    >
      <div className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,52%)] items-start gap-x-2 gap-y-3 @[32rem]:grid-cols-[minmax(0,1fr)_minmax(10rem,25%)] @[32rem]:gap-x-8">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <h3 className="text-base font-semibold wrap-break-word text-travel-text @[32rem]:text-lg">
              {leg.airline || "Airline unavailable"}
            </h3>
            {outboundPeriod && (
              <span className="text-xs text-travel-muted">
                {outboundPeriod}
              </span>
            )}
          </div>
          {lowest && (
            <span className="rounded-full bg-travel-accent-soft px-2 py-0.5 text-xs font-semibold text-travel-accent">
              Lowest fare
            </span>
          )}
        </div>
        <div className="min-w-0 text-right @[32rem]:row-span-2">
          <span
            aria-hidden="true"
            className="absolute inset-y-0 right-[calc(max(10rem,25%)+1rem)] hidden border-r border-dashed border-travel-border @[32rem]:block"
          />
          <p className="sr-only">Fare</p>
          {quote.state === "pending" ? (
            <p className="text-xs font-medium text-travel-warning">
              Return details and fare pending
            </p>
          ) : (
            <>
              <p
                className={
                  fare === null
                    ? "text-xs text-travel-muted"
                    : "text-xl leading-tight font-semibold tracking-tight wrap-break-word text-travel-text tabular-nums @[32rem]:text-3xl"
                }
              >
                {fare === null ? "Fare unavailable" : formatFare(fare)}
              </p>
              {fare !== null && (
                <FareBasis
                  basis={quote.priceBasis}
                  tripType={
                    quote.oneWay
                      ? "One-way"
                      : quote.returned
                        ? "Round trip"
                        : "Quoted fare"
                  }
                />
              )}
              {extraFare !== undefined && (
                <p className="mt-1 text-xs font-medium text-travel-muted">
                  {formatFare(extraFare)} above lowest
                </p>
              )}
            </>
          )}
        </div>
        <div className="col-span-full border-t border-travel-border pt-2 @[32rem]:col-span-1 @[32rem]:border-0 @[32rem]:pt-0">
          <LegSchedule label="Outbound" leg={leg} showLabel={false} />
        </div>
        {quote.state === "complete" && (quote.returned || !quote.oneWay) && (
          <div className="col-span-full grid min-w-0 grid-cols-1 border-t border-dashed border-travel-border pt-2 @[32rem]:col-span-1">
            {quote.returned ? (
              <LegSchedule
                label="Return"
                leg={quote.returned}
                compact
                showPeriod={periodLegs?.includes("return")}
                showAirline={quote.returned.airline !== leg.airline}
              />
            ) : (
              <p className="col-span-full text-xs text-travel-muted">
                Return details unavailable
              </p>
            )}
          </div>
        )}
        {actions && (
          <div className="col-span-full @[32rem]:col-span-1 @[32rem]:col-start-2 @[32rem]:self-end @[32rem]:justify-self-end">
            {actions}
          </div>
        )}
      </div>
      {difference && (
        <p className="mt-3 border-t border-travel-border pt-2 text-sm font-medium text-travel-muted">
          {difference}
        </p>
      )}
      <FlightConnections
        leg={leg}
        returned={quote.state === "complete" ? quote.returned : null}
      />
    </article>
  )
}
