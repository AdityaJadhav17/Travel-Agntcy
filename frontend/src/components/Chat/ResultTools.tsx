import { memo, useRef, useState, type ReactNode } from "react"
import type { TravelResult } from "@/types/travelResult"
import { comparableFare } from "@/utils/flightDisplay"
import TripDialog from "./TripDialog"
import FlightComparison from "./FlightComparison"
import TripTimeline from "./TripTimeline"

export default memo(function ResultTools({ result }: { result: TravelResult }) {
  const flights = result.flights.filter(
    (f) => comparableFare(f, result.is_one_way) !== null,
  )
  const actions = (["Compare flights", "Trip timeline"] as const).filter(
    (name) =>
      name === "Compare flights"
        ? flights.length > 1
        : result.flights.length ||
          result.hotels.length ||
          result.activities.length,
  )
  if (!actions.length) return null
  return (
    <div className="flex items-center gap-1 text-sm max-[360px]:text-xs">
      {actions.map((name) => (
        <Tool key={name} name={name}>
          {name === "Compare flights" ? (
            <FlightComparison result={result} flights={flights} />
          ) : (
            <TripTimeline result={result} />
          )}
        </Tool>
      ))}
    </div>
  )
})

function Tool({ name, children }: { name: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [visited, setVisited] = useState(false)
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={name}
        aria-haspopup="dialog"
        className="min-h-11 rounded-lg px-1.5 font-medium text-travel-accent hover:bg-travel-accent-soft sm:px-2"
        onClick={() => {
          setVisited(true)
          dialog.current?.showModal()
        }}
      >
        {name === "Compare flights" ? "Compare" : "Timeline"}
      </button>
      <TripDialog
        title={name}
        trigger={trigger}
        dialog={dialog}
        wide={name === "Compare flights"}
      >
        {visited && children}
      </TripDialog>
    </>
  )
}
