import type { ChatHistoryItem } from "@/stores/chatDisplay"
import {
  formatTripDates,
  latestTripContext,
  type TripContext,
} from "@/types/tripContext"

const searchLabels: Record<NonNullable<TripContext["search_type"]>, string> = {
  flight_only: "Flights",
  full_trip: "Full trip",
  hotel_only: "Hotels",
  activity_only: "Activities",
}

export function tripLabel(chat: ChatHistoryItem) {
  const trip = latestTripContext(chat.messages)
  const fallback = chat.title.trim() || "Untitled trip"
  if (!trip) return { title: fallback, dates: "", details: "" }

  const localSearch =
    trip.search_type === "hotel_only" || trip.search_type === "activity_only"
  const title =
    !localSearch && trip.origin && trip.destination
      ? `${trip.origin} → ${trip.destination}`
      : trip.destination || fallback
  const firstDate =
    trip.search_type === "hotel_only"
      ? trip.hotel_check_in_date || trip.start_date
      : trip.start_date || trip.hotel_check_in_date
  const lastDate =
    trip.search_type === "hotel_only"
      ? trip.hotel_check_out_date || trip.end_date
      : !localSearch && trip.is_one_way
        ? ""
        : trip.end_date || trip.hotel_check_out_date
  const dates = formatTripDates(firstDate, lastDate)
  const type = trip.search_type && searchLabels[trip.search_type]
  const direction =
    !localSearch && trip.is_one_way !== null
      ? trip.is_one_way
        ? "One-way"
        : "Round trip"
      : ""
  return {
    title,
    dates,
    details: [type, direction].filter(Boolean).join(" · "),
  }
}

function calendarDay(date: Date) {
  return (
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  )
}

const groupNames = [
  "Today",
  "Yesterday",
  "Previous 7 days",
  "Previous 30 days",
  "Older",
]

export function tripGroups(history: ChatHistoryItem[]) {
  const sorted = [...history].sort(
    (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
  )
  if (sorted.length === 0) return []
  if (sorted.length <= 5) return [{ name: "", trips: sorted }]
  const today = calendarDay(new Date())
  const groups = groupNames.map((name) => ({
    name,
    trips: [] as ChatHistoryItem[],
  }))
  for (const trip of sorted) {
    const age = today - calendarDay(trip.timestamp)
    const index =
      age <= 0 ? 0 : age === 1 ? 1 : age <= 7 ? 2 : age <= 30 ? 3 : 4
    groups[index].trips.push(trip)
  }
  return groups.filter(({ trips }) => trips.length > 0)
}

export function filterTrips(history: ChatHistoryItem[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  if (!terms[0]) return history
  return history.filter((chat) => {
    const { title, dates, details } = tripLabel(chat)
    const searchable = [
      title,
      dates,
      details,
      chat.title,
      chat.messages.find((m) => m.role === "user")?.content,
    ]
      .join(" ")
      .toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}
