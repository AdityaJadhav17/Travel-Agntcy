import { useState } from "react"
import type { TravelResult, FlightLeg } from "@/types/travelResult"
import { formatTripDates } from "@/types/tripContext"
import { formatFlightSchedule, formatFare } from "@/utils/flightDisplay"

const field =
  "min-h-11 w-full rounded-lg border border-travel-control bg-travel-surface px-2 text-base"
export default function TripTimeline({ result: r }: { result: TravelResult }) {
  const [flightIndex, setFlight] = useState(0)
  const [hotelIndex, setHotel] = useState(0)
  const [plans, setPlans] = useState<Record<string, string>>({})
  const flight = r.flights[flightIndex]
  const stay = r.hotels[hotelIndex]
  const events: {
    date: string
    title: string
    detail: string
    warning?: boolean
  }[] = []
  function addLeg(
    leg: FlightLeg,
    label: string,
    from: string,
    to: string,
    fallback: string,
  ) {
    const dep = formatFlightSchedule(leg.departure_time)
    const arr = formatFlightSchedule(leg.arrival_time)
    events.push({
      date:
        dep.dayStamp === null
          ? fallback
          : leg.departure_time.trim().slice(0, 10),
      title:
        label +
        " · " +
        (leg.departure_airport || from) +
        " → " +
        (leg.arrival_airport || to),
      detail:
        leg.airline +
        " · " +
        dep.time +
        " → " +
        arr.time +
        (arr.date ? " · Arrives " + arr.date : ""),
    })
  }
  if (flight) addLeg(flight, "Outbound", r.origin, r.destination, r.start_date)
  const start = stay?.check_in_date || r.hotel_check_in_date || r.start_date
  const end = stay?.check_out_date || r.hotel_check_out_date || r.end_date
  if (stay) {
    const arrival = flight && formatFlightSchedule(flight.arrival_time).dayStamp
    const late = arrival != null && arrival > Date.parse(start)
    const warning =
      late ||
      stay.provisional ||
      stay.timing_status === "incompatible" ||
      stay.timing_status === "needs_confirmation" ||
      flightIndex !== 0
    events.push({
      date: start,
      title: "Check in · " + stay.name,
      detail: late
        ? "Your flight arrives after the check-in date. Confirm the property will hold your room."
        : warning
          ? "Confirm arrival timing with the property."
          : stay.timing_message || "Check arrival times with the property.",
      warning,
    })
    events.push({ date: end, title: "Check out · " + stay.name, detail: "" })
  }
  const first = r.start_date || start
  const last = r.end_date || end || first
  const outside = (date: string) =>
    Boolean(date && ((first && date < first) || (last && date > last)))
  for (const activity of r.activities) {
    const date = plans[activity.id]
    if (date && !outside(date))
      events.push({ date, title: activity.name, detail: "Planned activity" })
  }
  if (flight?.return_flight && !r.is_one_way)
    addLeg(flight.return_flight, "Return", r.destination, r.origin, r.end_date)
  else if (flight && !r.is_one_way)
    events.push({
      date: r.end_date,
      title: "Return unconfirmed",
      detail: "Check for a complete round trip.",
      warning: true,
    })
  events.sort((a, b) => a.date.localeCompare(b.date))
  return (
    <div className="space-y-4 pb-4 text-sm">
      <p className="text-travel-muted">
        Preview only. Changes stay here until you leave this result. Times are
        local.
      </p>
      {r.flights.length > 1 && (
        <label className="block">
          Flight option
          <select
            className={field}
            value={flightIndex}
            onChange={(e) => setFlight(+e.target.value)}
          >
            {r.flights.map((f, i) => (
              <option value={i} key={f.id}>
                {i + 1}. {f.airline} ·{" "}
                {formatFlightSchedule(f.departure_time).time}
                {f.total_usd !== null && " · " + formatFare(f.total_usd)}
              </option>
            ))}
          </select>
        </label>
      )}
      {r.hotels.length > 1 && (
        <label className="block">
          Hotel option
          <select
            className={field}
            value={hotelIndex}
            onChange={(e) => setHotel(+e.target.value)}
          >
            {r.hotels.map((h, i) => (
              <option value={i} key={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ol className="ml-2 border-l border-travel-control" aria-live="polite">
        {events.map(({ date, title, detail, warning }, i) => (
          <li className="relative pb-4 pl-5 last:pb-0" key={i}>
            <span className="absolute top-1 -left-1.5 size-3 rounded-full border-2 border-travel-surface bg-travel-accent" />
            <p className="text-xs font-semibold text-travel-accent">
              {formatTripDates(date, "") || "Date unconfirmed"}
            </p>
            <p className="font-semibold">{title}</p>
            <p
              className={warning ? "text-travel-warning" : "text-travel-muted"}
            >
              {detail}
            </p>
          </li>
        ))}
      </ol>
      {r.activities.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-semibold">Plan activities</legend>
          {r.activities.map((a) => (
            <label key={a.id} className="block">
              {a.name}
              <input
                className={field}
                type="date"
                min={first}
                max={last}
                aria-invalid={outside(plans[a.id])}
                value={plans[a.id] || ""}
                onChange={(e) => setPlans({ ...plans, [a.id]: e.target.value })}
              />
              {outside(plans[a.id]) && (
                <span role="alert" className="block text-travel-warning">
                  Choose a date within your trip.
                </span>
              )}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  )
}
