import TripDialog from "./TripDialog"
import {
  useRef,
  useLayoutEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { ChevronDown } from "lucide-react"
import { formatTripDates, type TripContext } from "@/types/tripContext"

const formatDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})
const day = (value: string) =>
  value ? formatDate.format(new Date(value)) : "Not set"
const fieldStyle =
  "min-h-11 min-w-0 w-full text-base md:text-sm rounded-md border border-travel-control bg-travel-surface px-2 text-travel-text"
const actionStyle =
  "min-h-11 rounded-md px-2 text-sm font-medium text-travel-text hover:bg-travel-selected focus-visible:outline-2 focus-visible:outline-travel-accent disabled:opacity-50"

export default function TripSummary({
  compact,
  trip,
  composerLabel,
  showDetails,
  disabled,
  onSearch,
}: {
  compact: boolean
  trip: TripContext
  composerLabel: ReactNode
  showDetails: boolean
  disabled: boolean
  onSearch: (prompt: string) => void
}) {
  const [editing, setEditing] = useState<
    "dates" | "travelers" | "budget" | null
  >(null)
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    if (compact && expanded) dialog.current?.showModal()
  }, [compact, expanded])
  const controlsId = useId()
  const [children, setChildren] = useState(trip.children ?? 0)
  const [error, setError] = useState("")
  const flight =
    trip.search_type === "flight_only" || trip.search_type === "full_trip"
  const hotel = trip.search_type === "hotel_only"
  const oneWay = flight && trip.is_one_way === true
  const start = hotel
    ? trip.hotel_check_in_date || trip.start_date
    : trip.start_date
  const end = hotel ? trip.hotel_check_out_date || trip.end_date : trip.end_date
  const route =
    flight || (!trip.search_type && trip.origin)
      ? `${trip.origin || "Origin not set"} → ${trip.destination || "Destination not set"}`
      : trip.destination || "Destination not set"
  const party =
    trip.adults === null
      ? "Travelers not set"
      : `${trip.adults} adult${trip.adults === 1 ? "" : "s"}${trip.children ? ` · ${trip.children} ${trip.children === 1 ? "child" : "children"}` : ""}`
  const dates = oneWay ? day(start) : formatTripDates(start, end)
  const displayDates = dates || "Dates not set"

  const [departure, setDeparture] = useState(start)
  const [returnDay, setReturnDay] = useState(end)
  const scope = hotel
    ? "full hotel stay"
    : trip.search_type === "full_trip"
      ? "airfare plus full hotel stay"
      : "airfare"
  function shift(days: number) {
    const move = (date: string) =>
      new Date(Date.parse(date) + days * 86400000).toISOString().split("T")[0]
    const dates = oneWay ? [departure] : [departure, returnDay]
    if (
      dates.some(
        (date) =>
          !date ||
          date.length !== 10 ||
          move(date).length !== 10 ||
          move(date).startsWith("0000"),
      )
    ) {
      setError("Choose valid dates before shifting.")
      return
    }
    setDeparture(move(departure))
    if (!oneWay) setReturnDay(move(returnDay))
    setError("")
  }
  function review(next: "dates" | "travelers" | "budget") {
    setDeparture(start)
    setReturnDay(end)
    setChildren(trip.children ?? 0)
    setError("")
    setEditing(next)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const values = new FormData(event.currentTarget)
    let prompt: string
    const limit = String(values.get("budget") ?? "")
    const budget = limit
      ? `Set my total budget USD ${limit} for the whole party for ${scope}. Exclude other costs.`
      : ""
    if (editing === "budget") {
      prompt = budget + " Keep all other trip details."
    } else if (editing === "dates") {
      const newStart = String(values.get("start") ?? "")
      const newEnd = String(values.get("end") ?? "")
      if (
        !newStart ||
        (!oneWay &&
          (!newEnd || newEnd < newStart || (hotel && newEnd === newStart)))
      ) {
        setError(
          hotel
            ? "Choose a check-out date after check-in."
            : "Choose a return date on or after departure.",
        )
        return
      }
      if (!limit && newStart === start && (oneWay || newEnd === end)) {
        setError("Choose a different date before searching.")
        return
      }
      prompt = hotel
        ? `Change the hotel stay to check-in ${newStart} and check-out ${newEnd}. Keep the other trip details.`
        : oneWay
          ? `Change the departure date to ${newStart} for my one-way flight. Keep the other trip details.`
          : `Change the trip dates to depart ${newStart} and return ${newEnd}. Keep the other trip details.`
    } else {
      const adultCount = Number(values.get("adults"))
      if (adultCount + children > 9) {
        setError("Choose up to nine travelers total.")
        return
      }
      const ages = Array.from({ length: children }, (_, index) =>
        Number(values.get(`child-${index}`)),
      )
      if (
        adultCount === trip.adults &&
        children === trip.children &&
        ages.every((age, index) => age === trip.children_ages[index])
      ) {
        setError("Change the traveler details before searching.")
        return
      }
      prompt = `Change the traveler count to ${adultCount} ${adultCount === 1 ? "adult" : "adults"} and ${children} ${children === 1 ? "child" : "children"}${children ? ` (ages ${ages.join(", ")})` : ""}. Keep the other trip details.`
    }
    if (editing === "dates" && limit) prompt += " " + budget
    setEditing(null)
    dialog.current?.close()
    setExpanded(false)
    onSearch(prompt)
  }

  const details = (
    <p className="wrap-break-word">
      <strong className="font-semibold text-travel-text">{route}</strong>
      {(hotel || flight || start || end) && ` · ${displayDates}`}
      {trip.search_type !== "activity_only" && ` · ${party}`}
      {flight &&
        trip.is_one_way !== null &&
        (oneWay ? " · One-way" : " · Round trip")}
    </p>
  )
  const editor = (
    <div id={controlsId}>
      <div className="flex flex-wrap gap-1 max-[380px]:text-xs max-[350px]:grid max-[350px]:grid-cols-3 max-[380px]:[&>button]:px-1 max-[350px]:[&>button]:text-xs">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={editing === "dates"}
          className={actionStyle}
          onClick={() => review("dates")}
        >
          Change dates
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={editing === "travelers"}
          className={actionStyle}
          onClick={() => review("travelers")}
        >
          Edit travelers
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={editing === "budget"}
          className={actionStyle}
          onClick={() => review("budget")}
        >
          Set budget
        </button>
      </div>
      {editing && !disabled && (
        <form
          key={editing}
          aria-label={
            editing === "dates"
              ? "Review dates"
              : editing === "budget"
                ? "Review budget"
                : "Review travelers"
          }
          onSubmit={submit}
          className={
            "mt-2 space-y-2 border-t border-travel-border py-2 max-[350px]:mt-1 max-[350px]:space-y-1 max-[350px]:py-1" +
            (compact ? "" : " max-h-[45dvh] overflow-y-auto")
          }
        >
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2 max-[350px]:gap-1">
            {editing === "dates" ? (
              <>
                <label className="space-y-1">
                  {hotel ? "Check-in" : "Departure"}
                  <input
                    className={fieldStyle}
                    type="date"
                    name="start"
                    value={departure}
                    onChange={(e) => setDeparture(e.target.value)}
                    required
                  />
                </label>
                {!oneWay && (
                  <label className="space-y-1">
                    {hotel ? "Check-out" : "Return"}
                    <input
                      className={fieldStyle}
                      type="date"
                      name="end"
                      value={returnDay}
                      onChange={(e) => setReturnDay(e.target.value)}
                      required
                    />
                  </label>
                )}
              </>
            ) : editing === "budget" ? null : (
              <>
                <label className="space-y-1">
                  Adults
                  <input
                    className={fieldStyle}
                    type="number"
                    name="adults"
                    min={1}
                    max={9}
                    defaultValue={trip.adults ?? ""}
                    required
                  />
                </label>
                <label className="space-y-1">
                  Children
                  <select
                    className={fieldStyle}
                    value={children}
                    onChange={(event) =>
                      setChildren(Number(event.currentTarget.value))
                    }
                  >
                    {Array.from({ length: 9 }, (_, count) => (
                      <option key={count} value={count}>
                        {count}
                      </option>
                    ))}
                  </select>
                </label>
                {Array.from({ length: children }, (_, index) => (
                  <label className="space-y-1" key={index}>
                    Child {index + 1} age
                    <input
                      className={fieldStyle}
                      type="number"
                      name={`child-${index}`}
                      min={0}
                      max={17}
                      defaultValue={trip.children_ages[index] ?? ""}
                      required
                    />
                  </label>
                ))}
              </>
            )}
          </div>
          {editing === "dates" && (
            <div className="flex flex-wrap items-center gap-1 max-[380px]:text-xs">
              <span className="sr-only sm:not-sr-only">
                Shift {oneWay ? "departure" : "both dates"}
              </span>
              {[-1, 1].map((delta) => (
                <button
                  type="button"
                  disabled={!departure || (!oneWay && !returnDay)}
                  className={actionStyle}
                  key={delta}
                  onClick={() => shift(delta)}
                >
                  {delta < 0 ? "1 day earlier" : "1 day later"}
                </button>
              ))}
            </div>
          )}
          {(editing === "budget" || editing === "dates") && (
            <label className="block">
              Total budget (USD){editing === "dates" ? " · Optional" : ""}
              <input
                className={fieldStyle}
                name="budget"
                type="number"
                step="0.01"
                min="0.01"
                max="999999999"
                required={editing === "budget"}
                placeholder="Enter amount"
              />
              <span className="text-xs">
                Covers {scope} for the whole party.
              </span>
            </label>
          )}
          {editing === "dates" &&
            trip.search_type === "full_trip" &&
            (trip.hotel_check_in_date || trip.hotel_check_out_date) && (
              <p className="text-travel-muted">
                Saved hotel dates stay {day(trip.hotel_check_in_date)} –{" "}
                {day(trip.hotel_check_out_date)}.
              </p>
            )}
          {error && (
            <p role="alert" className="text-travel-warning">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className={`${actionStyle} bg-travel-accent !text-travel-on-accent hover:!bg-travel-accent-hover`}
            >
              Search with changes
            </button>
            <button
              type="button"
              className={actionStyle}
              onClick={() =>
                compact ? dialog.current?.close() : setEditing(null)
              }
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  )
  return (
    <section
      aria-label="Trip details"
      className="mb-1.5 w-full text-sm text-travel-muted"
    >
      {(showDetails || (expanded && !compact)) && (
        <div className="trip-context">{details}</div>
      )}
      <div className="flex items-center justify-between gap-2">
        {composerLabel}
        {(flight || hotel) && (
          <button
            type="button"
            className={`${actionStyle} inline-flex shrink-0 items-center gap-1`}
            disabled={disabled}
            aria-expanded={expanded}
            aria-controls={controlsId}
            ref={trigger}
            aria-haspopup={compact ? "dialog" : undefined}
            onClick={() => {
              setExpanded(!expanded)
              setEditing(null)
            }}
          >
            Edit trip
            <ChevronDown
              aria-hidden="true"
              className={`size-4 ${expanded ? "rotate-180" : ""}`}
            />
          </button>
        )}
      </div>
      {(flight || hotel) &&
        (compact ? (
          <TripDialog
            dialog={dialog}
            trigger={trigger}
            title="Edit trip"
            onClose={() => {
              setExpanded(false)
              setEditing(null)
            }}
          >
            <div
              className={
                editing === "dates"
                  ? "mb-3 text-travel-muted max-[350px]:hidden"
                  : "mb-3 text-travel-muted"
              }
            >
              {details}
            </div>
            {editor}
          </TripDialog>
        ) : (
          <div hidden={!expanded}>{editor}</div>
        ))}
    </section>
  )
}
