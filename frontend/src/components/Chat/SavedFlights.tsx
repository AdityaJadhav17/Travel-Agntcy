import TripDialog from "./TripDialog"
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Bookmark, ChevronRight, ExternalLink } from "lucide-react"
import {
  createSavedFlight,
  readSavedFlights,
  savedFlightsKey,
  writeSavedFlights,
  type SavedFlight,
} from "@/stores/savedFlights"
import type { FlightCard, TravelResult } from "@/types/travelResult"
import { formatTripDates } from "@/types/tripContext"
import { formatFare, formatFlightSchedule } from "@/utils/flightDisplay"
import { flightSearchUrl } from "@/utils/flightSearchUrl"
import {
  checkSavedFare,
  fareCheckUnavailableReason,
  hasDifferentSavedAirports,
} from "@/utils/savedFareCheck"
import { FlightConnections, LegSchedule } from "./FlightOptionCard"

const SavedFlightsContext = createContext<{
  tripId: string
  flights: SavedFlight[]
  status: string
  error: boolean
  save: (flight: SavedFlight) => void
  remove: (id: string) => void
} | null>(null)

function loadFlights(tripId: string | null) {
  try {
    return tripId ? readSavedFlights(tripId) : []
  } catch {
    return []
  }
}

export function SavedFlightsProvider({
  tripId,
  children,
}: {
  tripId: string | null
  children: ReactNode
}) {
  const [stored, setStored] = useState(() => ({
    tripId,
    flights: loadFlights(tripId),
    status: "",
    error: false,
  }))
  if (stored.tripId !== tripId) {
    setStored({
      tripId,
      flights: loadFlights(tripId),
      status: "",
      error: false,
    })
  }

  useEffect(() => {
    if (!tripId) return
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== savedFlightsKey(tripId)) return
      try {
        const flights = readSavedFlights(tripId)
        setStored({ tripId, flights, status: "", error: false })
      } catch {
        setStored((current) => ({
          ...current,
          status: "Could not load saved flights from this browser.",
          error: true,
        }))
      }
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [tripId])

  function update(
    change: (stored: SavedFlight[]) => SavedFlight[],
    success: string,
  ) {
    if (!tripId) return
    try {
      const updated = change(readSavedFlights(tripId))
      writeSavedFlights(tripId, updated)
      setStored({ tripId, flights: updated, status: success, error: false })
    } catch {
      setStored((current) => ({
        ...current,
        status: "Could not update saved flights in this browser.",
        error: true,
      }))
    }
  }

  return (
    <SavedFlightsContext.Provider
      value={
        tripId && stored.tripId === tripId
          ? {
              tripId,
              flights: stored.flights,
              status: stored.status,
              error: stored.error,
              save: (flight) =>
                update(
                  (stored) =>
                    stored.some(({ id }) => id === flight.id)
                      ? stored
                      : [flight, ...stored],
                  "Flight saved to this trip.",
                ),
              remove: (flightId) =>
                update(
                  (stored) => stored.filter(({ id }) => id !== flightId),
                  "Flight removed from saved flights.",
                ),
            }
          : null
      }
    >
      {children}
    </SavedFlightsContext.Provider>
  )
}

const actionBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-travel-accent"
const actionClasses =
  actionBase +
  " border border-travel-control text-travel-text hover:bg-travel-selected"

export function SaveFlightButton({
  result,
  flight,
  destination,
  fare,
  departureDate,
  returnDate,
}: {
  result: TravelResult
  flight: FlightCard
  destination?: string
  fare?: number | null
  departureDate?: string
  returnDate?: string
}) {
  const saved = useContext(SavedFlightsContext)
  if (!saved) return null

  const snapshot = createSavedFlight(result, flight, {
    destination,
    fare,
    departureDate,
    returnDate,
  })
  if (!snapshot) return null

  const isSaved = saved.flights.some(({ id }) => id === snapshot.id)
  return (
    <button
      type="button"
      onClick={() => {
        if (isSaved) saved.remove(snapshot.id)
        else saved.save(snapshot)
      }}
      aria-pressed={isSaved}
      className={
        actionBase +
        (isSaved
          ? " bg-travel-accent-soft text-travel-accent"
          : " bg-travel-raised text-travel-text hover:bg-travel-selected")
      }
    >
      <Bookmark
        aria-hidden="true"
        className={isSaved ? "size-4 fill-current" : "size-4"}
      />
      {isSaved ? "Unsave option" : "Save option"}
    </button>
  )
}

const checkedDate = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",

  timeZoneName: "short",
})

function CheckedTime({ stamp }: { stamp: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const date = new Date(stamp)
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000))
  const age =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? minutes + " min ago"
        : minutes < 1440
          ? Math.floor(minutes / 60) + " hr ago"
          : null
  return (
    <time dateTime={stamp} title={date.toUTCString()}>
      {age && age + " · "}
      {checkedDate.format(date)}
    </time>
  )
}

const fareNotice = "Saved quotes can change in price or availability."

function priceBasis(flight: SavedFlight) {
  if (flight.priceScope === "requested_party") return "Total for the party"
  if (flight.priceScope === "per_traveler") return "Per traveler"
  return "Price basis unavailable"
}

function fareChange(original: number, current: number) {
  const cents = Math.round(current * 100) - Math.round(original * 100)
  if (cents === 0) return "Same as your saved fare"
  return (
    (cents > 0 ? "Up " : "Down ") +
    formatFare(Math.abs(cents) / 100) +
    " from your saved fare"
  )
}

function SavedFareActions({ flight }: { flight: SavedFlight }) {
  const [result, setResult] = useState<
    | Awaited<ReturnType<typeof checkSavedFare>>
    | { status: "checking" | "failed" }
    | null
  >(null)
  const request = useRef<AbortController | null>(null)
  const unavailableReason = fareCheckUnavailableReason(flight)
  const searchUrl = hasDifferentSavedAirports(flight)
    ? null
    : flightSearchUrl({ ...flight, returnDate: flight.returnDate || null })

  useEffect(() => () => request.current?.abort(), [])

  async function checkFare() {
    if (unavailableReason || request.current) return
    const controller = new AbortController()
    request.current = controller
    setResult({ status: "checking" })
    try {
      const current = await checkSavedFare(
        flight,
        AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      )
      if (!controller.signal.aborted) setResult(current)
    } catch {
      if (!controller.signal.aborted) setResult({ status: "failed" })
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  const checking = result?.status === "checking"

  return (
    <div className="space-y-2 border-t border-travel-border pt-3">
      <div aria-live="polite" className="text-xs text-travel-muted">
        {unavailableReason}
        {result?.status === "failed" && "Fare check failed. Please try again."}
        {result?.status === "unconfirmed" &&
          "Could not confirm this saved itinerary in the current search."}
        {result?.status === "matched" && (
          <p className="text-sm text-travel-text">
            <strong>Current fare {formatFare(result.fare)}</strong> ·{" "}
            {priceBasis(flight)}
            <span className="block font-medium text-travel-accent">
              {fareChange(flight.fare, result.fare)}
            </span>
          </p>
        )}
        {(result?.status === "matched" || result?.status === "unconfirmed") && (
          <p>
            Rechecked <CheckedTime stamp={result.checkedAt} />
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {!unavailableReason && (
          <button
            type="button"
            className={`${actionBase} bg-travel-accent text-travel-on-accent hover:bg-travel-accent-hover disabled:opacity-60`}
            onClick={checkFare}
            disabled={checking}
          >
            {checking
              ? "Checking fare…"
              : result?.status === "failed"
                ? "Retry fare check"
                : "Check current fare"}
          </button>
        )}
        {searchUrl && (
          <a
            className={actionClasses}
            href={searchUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Search on Google Flights{" "}
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        )}
      </div>
    </div>
  )
}

function SavedItinerary({
  flight,
  remove,
}: {
  flight: SavedFlight
  remove: (id: string) => void
}) {
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div>
          <h3 className="text-sm font-semibold text-travel-text">
            {flight.origin} → {flight.destination}
          </h3>
          <p className="text-xs text-travel-muted">
            {[
              formatTripDates(flight.departureDate, flight.returnDate),
              flight.returned ? "Round trip" : "One-way",
              `${flight.adults + flight.children} ${flight.adults + flight.children === 1 ? "traveler" : "travelers"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="text-sm text-travel-text">
          <span className="font-semibold">
            Quoted {formatFare(flight.fare)}
          </span>
          {" · "}
          {priceBasis(flight)}
        </div>
      </div>
      <p className="text-xs text-travel-muted">
        Fare checked <CheckedTime stamp={flight.checkedAt} />
      </p>
      <LegSchedule leg={flight.outbound} label="Outbound" showAirline />
      {flight.returned && (
        <div className="space-y-1">
          <p className="text-xs text-travel-muted">
            {flight.destination} →{" "}
            {flight.returned.arrival_airport || flight.origin}
          </p>
          <LegSchedule leg={flight.returned} label="Return" showAirline />
        </div>
      )}
      <FlightConnections leg={flight.outbound} returned={flight.returned} />
      <SavedFareActions flight={flight} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className={`${actionBase} text-travel-muted hover:bg-travel-raised`}
          onClick={() => remove(flight.id)}
        >
          Remove saved option
        </button>
      </div>
    </>
  )
}

function compactSummary(flight: SavedFlight) {
  const price = formatFare(flight.fare)
  const basis =
    flight.priceScope === "requested_party"
      ? `${price} for ${flight.adults + flight.children}`
      : flight.priceScope === "per_traveler"
        ? `${price} per traveler`
        : `${price} (basis unavailable)`
  const arrival = formatFlightSchedule(flight.outbound.arrival_time)
  return [
    flight.outbound.airline || flight.destination,
    basis,
    arrival.date && `Arrives ${arrival.date}`,
  ]
    .filter(Boolean)
    .join(" · ")
}

type SavedListProps = { flights: SavedFlight[]; remove: (id: string) => void }

function CompactSavedFlights({ flights, remove }: SavedListProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <section aria-label="Saved flights" className="mx-4 mt-1 shrink-0">
      <button
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-travel-border bg-travel-surface px-3 text-left text-sm hover:bg-travel-selected focus-visible:outline-travel-accent"
      >
        <span className="shrink-0 font-medium text-travel-accent">
          Saved flights ({flights.length})
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-travel-muted">
          {compactSummary(flights[0])}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
      </button>
      <TripDialog
        dialog={dialog}
        trigger={trigger}
        title={flights.length === 1 ? "Saved itinerary" : "Saved itineraries"}
      >
        <SavedList
          flights={flights}
          remove={(id) => {
            dialog.current?.close()
            remove(id)
          }}
        />
      </TripDialog>
    </section>
  )
}

function SavedList({ flights, remove }: SavedListProps) {
  return (
    <>
      <p className="text-xs text-travel-muted">{fareNotice}</p>
      {flights.map((flight) => (
        <article
          key={flight.id}
          className="mt-3 space-y-3 border-t border-travel-border py-3 first-of-type:border-0"
        >
          <SavedItinerary flight={flight} remove={remove} />
        </article>
      ))}
    </>
  )
}

export function SavedFlightsPanel({ compact }: { compact: boolean }) {
  const saved = useContext(SavedFlightsContext)
  if (!saved) return null

  const status = (
    <p
      aria-live="polite"
      className={
        saved.error ? "px-3 py-2 text-sm text-travel-warning" : "sr-only"
      }
    >
      {saved.status}
    </p>
  )
  if (!saved.flights.length) return status
  if (compact)
    return (
      <>
        {status}
        <CompactSavedFlights
          key={saved.tripId}
          flights={saved.flights}
          remove={saved.remove}
        />
      </>
    )
  return (
    <div className="mx-auto w-full max-w-[928px] px-4 pt-2 sm:px-6">
      {status}
      <details className="rounded-lg border border-travel-border bg-travel-surface">
        <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-travel-text hover:bg-travel-selected focus-visible:outline-2 focus-visible:outline-travel-accent">
          Saved flights ({saved.flights.length})
        </summary>
        <section
          aria-label="Saved flights"
          className="max-h-[40dvh] space-y-2 overflow-y-auto border-t border-travel-border p-3"
        >
          <SavedList
            key={saved.tripId}
            flights={saved.flights}
            remove={saved.remove}
          />
        </section>
      </details>
    </div>
  )
}
