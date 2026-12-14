import type { TravelResult } from "../src/types/travelResult"

export const result: TravelResult = {
  version: 1,
  kind: "flight_only",
  origin: "DFW",
  destination: "SFO",
  start_date: "2027-02-19",
  end_date: "2027-02-26",
  searched_at: "2027-01-01T10:00:00Z",
  adults: 3,
  children: 0,
  rooms: 1,
  is_one_way: false,
  flights: [720, 780].map((total_usd, index) => ({
    id: String(index),
    airline: index ? "Day Air" : "Valley Air",
    total_usd,
    price_scope: "requested_party",
    stops: 0,
    departure_time: index ? "2027-02-19 13:00" : "2027-02-19 23:00",
    arrival_time: index ? "2027-02-19 14:50" : "2027-02-20 00:50",
    return_flight: {
      airline: "Valley Air",
      departure_time: "2027-02-26 13:00",
      arrival_time: "2027-02-26 18:20",
      stops: 0,
    },
  })),
  hotels: [],
  activities: [],
  total_usd: null,
  notice: "",
}
