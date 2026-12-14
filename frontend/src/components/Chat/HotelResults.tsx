import { memo, useState } from "react"
import { BedDouble, Star, MapPin } from "lucide-react"
import type { HotelCard, TravelResult } from "@/types/travelResult"
import { formatTripDates } from "@/types/tripContext"
import { usd } from "@/utils/flightDisplay"

const accommodationReasonLabels: Record<string, string> = {
  known_hostel_excluded:
    "The listing indicates a hostel, which does not match your hotel preference.",
  known_hotel_excluded:
    "The listing indicates a hotel, which does not match your hostel preference.",
  known_nonhotel_property_type:
    "The provider identified a non-hotel property type.",
  known_nonhostel_property_type:
    "The provider identified a non-hostel property type.",
  hotel_property_evidence: "The provider identifies this property as a hotel.",
  hostel_property_evidence:
    "The provider identifies this property as a hostel.",
  listing_name_suggests_hostel:
    "The listing name suggests this may be a hostel.",
  property_type_unverified: "The provider did not confirm the property type.",
  room_privacy_unverified:
    "The provider did not confirm whether the room is private.",
  non_private_room_evidence:
    "The provider indicates this is not a private room.",
  shared_room_evidence:
    "The provider indicates this is a shared or dormitory room.",
  private_room_evidence: "The provider identifies this as a private room.",
  private_room_not_required: "A private room was not required.",
}

const accommodationMatchLabels: Record<string, string> = {
  hotel_property_evidence: "Hotel type confirmed",
  hostel_property_evidence: "Hostel type confirmed",
  private_room_evidence: "Listed as a private room",
}

const accommodationExceptionLabels: Record<string, string> = {
  known_hostel_excluded: "Hostel listing does not meet hotel requirement",
  known_hotel_excluded: "Hotel listing does not meet hostel requirement",
  known_nonhotel_property_type: "Hotel type requirement unmet",
  known_nonhostel_property_type: "Hostel type requirement unmet",
  property_type_unverified: "Property type unconfirmed",
  room_privacy_unverified: "Room privacy unconfirmed",
  non_private_room_evidence: "Private room requirement unmet",
  shared_room_evidence: "Shared room only",
}

const humanizeEvidenceSource = (source: string) => {
  if (
    source.toLowerCase() === "serpapi_google_hotels" ||
    source.toLowerCase() === "serpapigooglehotels"
  )
    return "SerpAPI Google Hotels"
  return source
    .replace(/[_./:-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function HotelAccommodation({ hotel }: { hotel: HotelCard }) {
  const { accommodation_status: status, accommodation_evidence: evidence } =
    hotel
  const reasons = hotel.accommodation_reasons ?? []
  const type = [
    hotel.property_type ?? evidence?.property_type,
    hotel.room_type ?? evidence?.room_type,
  ]
    .filter(Boolean)
    .join(" / ")
  const source = hotel.accommodation_evidence_source ?? evidence?.source
  const hasException = status === "contradicted" || status === "unknown"
  const labels = hasException
    ? accommodationExceptionLabels
    : accommodationMatchLabels
  const statusLabels = reasons.map((reason) => labels[reason]).filter(Boolean)
  const statusText =
    statusLabels.join(" · ") ||
    (status === "contradicted"
      ? "Does not meet the accommodation preference"
      : status === "unknown"
        ? "Accommodation type or room details unverified"
        : "")

  return (
    <>
      {statusText && (
        <p
          className={
            hasException
              ? "mt-1 text-sm font-medium text-travel-warning"
              : "mt-1 text-sm text-travel-muted"
          }
        >
          {statusText}
        </p>
      )}
      {(type || source || reasons.length > 0) && (
        <details className="mt-1 text-sm text-travel-muted">
          <summary className="w-fit cursor-pointer">Room details</summary>
          <div className="mt-1 space-y-1 pl-4">
            {type && <p>{type}</p>}
            {source && <p>Evidence: {humanizeEvidenceSource(source)}</p>}
            {reasons.length > 0 && (
              <p>
                {reasons
                  .map(
                    (reason) =>
                      accommodationReasonLabels[reason] ??
                      "Confirm accommodation details with the property.",
                  )
                  .join(" ")}
              </p>
            )}
          </div>
        </details>
      )}
    </>
  )
}

const field =
  "min-h-11 rounded-xl border border-travel-control bg-travel-surface px-2 text-base"
export default memo(function HotelResults({
  result,
  interactive,
}: {
  result: TravelResult
  interactive: boolean
}) {
  const [sort, setSort] = useState("original")
  const [cap, setCap] = useState("")
  const hotels = result.hotels.filter(
    (h) => !cap || (h.total_usd !== null && h.total_usd <= Number(cap)),
  )
  const rank = (h: HotelCard) =>
    sort === "total"
      ? (h.total_usd ?? Infinity)
      : -((sort === "rating" ? h.overall_rating : h.location_rating) ?? -1)
  if (sort !== "original") hotels.sort((a, b) => rank(a) - rank(b))
  return (
    <div className="space-y-2">
      {result.kind !== "hotel_only" && (
        <h3 className="font-semibold text-travel-text">Hotels</h3>
      )}
      {interactive && result.hotels.length > 1 && (
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Sort stays
            <select
              className={field}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="original">Search order</option>
              <option value="total">Lowest full stay</option>
              <option value="rating">Highest rating</option>
              <option value="location">Best location</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Max stay (USD)
            <input
              className={field + " w-32"}
              type="number"
              min="0"
              step="0.01"
              placeholder="Any price"
              value={cap}
              onChange={(e) => setCap(e.target.value)}
            />
          </label>
          {cap !== "" && (
            <>
              <button
                type="button"
                className="min-h-11 px-2 text-travel-accent"
                onClick={() => setCap("")}
              >
                Clear limit
              </button>
              <p role="status" className="w-full text-travel-muted">
                {hotels.length} of {result.hotels.length} stays within the
                limit. Only full-stay quotes are included.
              </p>
            </>
          )}
        </div>
      )}
      {hotels.map((hotel) => {
        const total = hotel.total_usd
        const stayStart =
          hotel.check_in_date || result.hotel_check_in_date || result.start_date
        const stayEnd =
          hotel.check_out_date || result.hotel_check_out_date || result.end_date
        const separateStay =
          result.kind !== "hotel_only" ||
          stayStart !== result.start_date ||
          stayEnd !== result.end_date
        const timingWarning =
          hotel.provisional ||
          hotel.timing_status === "incompatible" ||
          hotel.timing_status === "needs_confirmation"
        const lateCheckInUnconfirmed =
          hotel.timing_status === "needs_confirmation" &&
          (hotel.timing_reason_codes?.some((code) =>
            [
              "prior_night_booking_or_late_arrival_needs_confirmation",
              "arrival_after_provider_checkin_window",
              "late_arrival_retention_unknown",
            ].includes(code),
          ) ||
            /late arrival retention/i.test(hotel.timing_message ?? ""))
        const nightly = hotel.nightly_usd
        const price =
          total !== null
            ? `${usd(total)} full stay`
            : nightly !== null
              ? `${usd(nightly)} nightly`
              : "Price unavailable"
        const secondary = [
          total !== null && nightly !== null && `${usd(nightly)} nightly`,
          total === null && nightly !== null && "Full-stay price unavailable",
        ]
          .filter(Boolean)
          .join(" · ")

        return (
          <article
            key={hotel.id}
            className="travel-offer space-y-3 rounded-2xl border border-travel-border bg-travel-surface p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="flex min-w-0 items-start gap-2 text-lg font-semibold tracking-tight wrap-anywhere text-travel-text">
                <BedDouble
                  aria-hidden="true"
                  className="mt-1 size-5 shrink-0 text-travel-accent"
                />
                {hotel.name}
              </h3>
              <p
                className={
                  total === null && nightly === null
                    ? "text-travel-muted"
                    : "text-xl font-semibold tracking-tight text-travel-text tabular-nums"
                }
              >
                {price}
              </p>
            </div>
            {secondary && (
              <p className="text-sm text-travel-muted">{secondary}</p>
            )}
            {separateStay && (stayStart || stayEnd) && (
              <p className="text-sm text-travel-muted">
                Stay: {formatTripDates(stayStart, stayEnd)}
              </p>
            )}
            {(hotel.overall_rating !== null ||
              hotel.location_rating !== null) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-travel-border pt-2 text-sm">
                {hotel.overall_rating !== null && (
                  <span className="inline-flex items-center gap-1">
                    <Star
                      aria-hidden="true"
                      className="size-4 text-travel-accent"
                    />
                    Rating {hotel.overall_rating}/5
                  </span>
                )}
                {hotel.location_rating !== null && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin
                      aria-hidden="true"
                      className="size-4 text-travel-accent"
                    />
                    Location {hotel.location_rating}/5
                  </span>
                )}
              </div>
            )}
            <HotelAccommodation hotel={hotel} />
            {(hotel.timing_message || hotel.timing_status) && (
              <p
                className={`mt-1 text-sm ${timingWarning ? "rounded-lg bg-travel-warning-soft px-3 py-2 text-travel-warning" : "text-travel-muted"}`}
              >
                {lateCheckInUnconfirmed
                  ? "Late check-in needs confirmation. Ask the property if it will hold your room."
                  : hotel.timing_message ||
                    (hotel.timing_status === "needs_confirmation"
                      ? "Arrival timing needs confirmation."
                      : hotel.timing_status === "incompatible"
                        ? "Arrival timing is incompatible with these stay dates."
                        : "Arrival timing is compatible with these stay dates.")}
              </p>
            )}
          </article>
        )
      })}
    </div>
  )
})
