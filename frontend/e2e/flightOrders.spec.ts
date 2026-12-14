import { expect, test } from "@playwright/test"
import { flightOrders } from "../src/utils/flightDisplay"
import type { FlightCard } from "../src/types/travelResult"

const base: FlightCard = {
  id: "overnight",
  airline: "Valley Air",
  stops: 0,
  departure_time: "2027-02-19 23:00",
  arrival_time: "2027-02-20 00:50",
  arrival_airport: "SFO",
  duration_minutes: 230,
  total_usd: 200,
  price_scope: "requested_party",
  return_flight: null,
}
const earlier: FlightCard = {
  ...base,
  id: "day",
  departure_time: "2027-02-19 13:00",
  arrival_time: "2027-02-19 14:30",
  duration_minutes: 210,
  total_usd: 240,
}

test("flight orders use local dates and reported durations without changing the original list", () => {
  const flights = [base, earlier]
  const orders = flightOrders(flights, true)
  const ids = (key: string) =>
    orders.find((item) => item.value === key)?.flights.map((f) => f.id)
  expect(ids("arrival")).toEqual(["day", "overnight"])
  expect(ids("duration")).toEqual(["day", "overnight"])
  expect(ids("fare")).toEqual(["overnight", "day"])
  expect(flights).toEqual([base, earlier])
})

test("avoid ranking incompatible prices, airports and incomplete timing data", () => {
  const options = (change: Partial<FlightCard>) =>
    flightOrders([base, { ...earlier, ...change }], true).map(
      (item) => item.value,
    )
  expect(options({ price_scope: null })).not.toContain("fare")
  expect(options({ price_scope: "per_traveler" })).not.toContain("fare")
  expect(options({ arrival_airport: "OAK" })).not.toContain("arrival")
  expect(options({ arrival_time: "00:10" })).not.toContain("arrival")
  expect(options({ duration_minutes: null })).not.toContain("duration")
})
