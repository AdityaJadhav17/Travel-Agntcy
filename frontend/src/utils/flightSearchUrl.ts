interface FlightSearchDetails {
  origin: string
  destination: string
  departureDate: string
  returnDate?: string | null
  adults: number
  children: number
}

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  )
}

export function flightSearchUrl({
  origin,
  destination,
  departureDate,
  returnDate,
  adults,
  children,
}: FlightSearchDetails): string | null {
  const from = origin.trim()
  const to = destination.trim()
  if (
    !from ||
    !to ||
    !isCalendarDate(departureDate) ||
    (returnDate != null &&
      (!isCalendarDate(returnDate) || returnDate < departureDate)) ||
    !Number.isInteger(adults) ||
    adults < 1 ||
    !Number.isInteger(children) ||
    children < 0
  )
    return null

  const travelers = [
    `${adults} ${adults === 1 ? "adult" : "adults"}`,
    children > 0 && `${children} ${children === 1 ? "child" : "children"}`,
  ].filter(Boolean)
  const dates = returnDate
    ? `on ${departureDate} returning ${returnDate}`
    : `on ${departureDate}`
  const search = new URL("https://www.google.com/travel/flights")
  search.searchParams.set(
    "q",
    `${returnDate ? "Round-trip" : "One-way"} flights from ${from} to ${to} ${dates} for ${travelers.join(" and ")}`,
  )
  return search.href
}
