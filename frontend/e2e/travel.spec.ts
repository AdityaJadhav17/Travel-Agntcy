import { randomUUID } from "node:crypto"
import { test, expect, type Page } from "@playwright/test"
import { observeTravelStreams, observedStreamResult } from "./streamObserver"

test.beforeEach(async ({ page }) => {
  await observeTravelStreams(page)
})

const api = process.env.E2E_API_URL || "http://localhost:8000"
const start = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)
const end = new Date(Date.now() + 63 * 86400000).toISOString().slice(0, 10)

async function send(page: Page, prompt: string) {
  const response = page.waitForResponse(
    (reply) =>
      reply.url().endsWith("/agent/prompt/stream") &&
      reply.request().method() === "POST",
  )
  await page.getByRole("textbox").fill(prompt)
  await page.getByRole("textbox").press("Enter")
  const result = await response
  expect(result.status()).toBe(200)
  const finalResult = await observedStreamResult(page, result)
  const requestId = result.request().postDataJSON().request_id
  const events = await page.evaluate((id) => {
    const target = window as typeof window & {
      travelStreamBytes: Record<string, string>
    }
    return (target.travelStreamBytes[id] || "")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  }, requestId)
  return { ...finalResult, _events: events }
}

test("flight time follow-ups keep the trip and show matching quotes", async ({
  page,
}) => {
  await page.goto("/")
  const evening = await send(
    page,
    `Find one-way evening flights from Seattle to Chicago on ${start}`,
  )
  expect(evening.travel_result.flights).toMatchObject([
    { departure_time: `${start} 19:00` },
  ])
  await expect(page.getByRole("article").first()).toContainText("Evening")
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText(/outbound departure 18:00/),
  ).toBeVisible()

  const compared = await send(page, "Show me different times of the day")
  expect(compared.travel_result).toMatchObject({
    origin: "SEA",
    destination: "Chicago",
    start_date: start,
    flights: [
      { departure_time: `${start} 08:00` },
      { departure_time: `${start} 15:00` },
      { departure_time: `${start} 19:00` },
    ],
  })

  const empty = await send(page, "Leave after 10 p.m.")
  expect(empty.travel_result).toBeFalsy()
  await expect(
    page.getByText(/I found no priced flights for outbound departure/),
  ).toBeVisible()
  const relaxed = await send(page, "Any time")
  expect(relaxed.travel_result.flights).toHaveLength(3)
  expect(relaxed.travel_result.departure_period_legs).toEqual([])

  const ambiguous = await send(page, "After 7")
  expect(ambiguous.travel_result).toBeFalsy()
  await expect(page.getByText(/7 a\.m\. or 7 p\.m\./)).toBeVisible()
  const resolved = await send(page, "PM")
  expect(resolved.travel_result.flights).toMatchObject([
    { departure_time: `${start} 19:00` },
  ])

  const nearby = await send(
    page,
    "Show cheaper dates, but only evening flights",
  )
  expect(nearby.travel_result).toMatchObject({
    kind: "date_comparison",
    start_date: start,
    notice: expect.stringContaining("18:00–24:00"),
  })
  expect(nearby.travel_result.date_alternatives).toHaveLength(7)
  for (const option of nearby.travel_result.date_alternatives) {
    expect(option.flight.departure_time).toBe(`${option.departure_date} 19:00`)
  }
})

test("structured cards survive rewritten narrative and reload", async ({
  page,
}) => {
  await page.route("**/agent/prompt/stream", async (route) => {
    const response = await route.fetch()
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    const hasResult = events.some(
      (event) => event.type === "done" && event.result.travel_result,
    )
    await route.fulfill({
      response,
      body:
        events
          .map((event) =>
            hasResult && event.type === "done"
              ? {
                  ...event,
                  result: {
                    ...event.result,
                    response: "Narrative wording changed after search.",
                  },
                }
              : hasResult && event.type === "text"
                ? { ...event, text: "" }
                : event,
          )
          .map((event) => JSON.stringify(event))
          .join("\n") + "\n",
    })
  })
  await page.goto("/")
  await send(page, "Plan Dallas to New York")
  const result = await send(page, `${start} to ${end}`)
  expect(result.travel_result).toMatchObject({
    version: 1,
    kind: "full_trip",
    total_usd: 540,
  })
  const cards = page.getByRole("region", { name: "Travel results" })
  await expect(
    cards.getByRole("heading", { name: "Fixture Air" }),
  ).toBeVisible()
  await expect(cards.getByText("Fixture Central Hotel")).toBeVisible()
  const notes = page.getByRole("menuitem", {
    name: "Original response",
    exact: true,
  })
  await expect(
    page.getByText("Narrative wording changed after search."),
  ).toBeHidden()
  await cards.getByRole("button", { name: "Result actions" }).click()
  await notes.click()
  await expect(
    page.getByText("Narrative wording changed after search."),
  ).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  await expect(cards.getByText("Fixture Central Hotel")).toBeVisible()
})

test("renders requested counts, accommodation evidence and provisional timing labels", async ({
  page,
}) => {
  await page.route("**/agent/prompt/stream", async (route) => {
    const response = await route.fetch()
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    const body = events.map((event) => {
      if (event.type !== "done" || !event.result.travel_result) return event
      const result = event.result.travel_result
      const hotel = result.hotels[0]
      if (hotel) {
        hotel.property_type = "hotel"
        hotel.room_type = "private room"
        hotel.accommodation_evidence_source = "serpapi_google_hotels"
        hotel.accommodation_status = "matched"
        hotel.accommodation_reasons = [
          "hotel_property_evidence",
          "private_room_evidence",
        ]
        hotel.total_usd = 250
        hotel.nightly_usd = 125
        hotel.check_in_date = start
        hotel.check_out_date = end
        hotel.timing_status = "needs_confirmation"
        hotel.timing_message = "Late arrival retention needs confirmation."
        hotel.arrival_at_hotel = `${start} 00:30`
        hotel.provisional = true
        result.hotels = [
          hotel,
          {
            ...hotel,
            id: "fixture-nightly-only",
            name: "Nightly Quote",
            total_usd: null,
            accommodation_status: "contradicted",
            accommodation_reasons: ["shared_room_evidence"],
            room_type: "shared room",
          },
          {
            ...hotel,
            id: "fixture-price-unavailable",
            name: "No Quote",
            total_usd: null,
            nightly_usd: null,
            accommodation_status: "unknown",
            accommodation_reasons: ["room_privacy_unverified"],
            room_type: null,
          },
        ]
      }
      result.hotel_check_in_date = start
      result.hotel_check_out_date = end
      result.activity_result_count = 3
      result.activities = [1, 2, 3].map((number) => ({
        id: `fixture-activity-${number}`,
        name: `Fixture Activity ${number}`,
        type: "Museum",
        rating: null,
      }))
      return { ...event, result: { ...event.result, travel_result: result } }
    })
    await route.fulfill({
      response,
      body: body.map((event) => JSON.stringify(event)).join("\n") + "\n",
    })
  })
  await page.goto("/")
  await send(page, "Plan Dallas to New York")
  await send(page, `${start} to ${end}`)
  const cards = page.getByRole("region", { name: "Travel results" })
  await expect(cards.getByText("Fixture Activity 1")).toBeVisible()
  await expect(cards.getByText("Fixture Activity 3")).toBeVisible()
  await expect(cards.getByText("Fixture Activity 4")).toHaveCount(0)
  await expect(cards.getByText(/Listed as a private room/)).toHaveClass(
    /text-travel-muted/,
  )
  const fullStay = cards.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Fixture Central Hotel" }),
  })
  const nightly = cards
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Nightly Quote" }) })
  const unpriced = cards
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "No Quote" }) })
  await expect(fullStay.getByText("$250.00 full stay")).toHaveClass(
    /font-semibold/,
  )
  await expect(nightly.getByText("$125.00 nightly")).toHaveClass(
    /font-semibold/,
  )
  await expect(nightly.getByText(/Full-stay price unavailable/)).toBeVisible()
  await expect(
    unpriced.getByText("Price unavailable", { exact: true }),
  ).toBeVisible()
  await expect(nightly.getByText("Shared room only")).toHaveClass(
    /text-travel-warning/,
  )
  await expect(unpriced.getByText("Room privacy unconfirmed")).toHaveClass(
    /text-travel-warning/,
  )
  await expect(
    fullStay.getByText(/Evidence: SerpAPI Google Hotels/),
  ).toBeHidden()
  await fullStay.getByText("Room details", { exact: true }).click()
  await expect(fullStay.getByText(/hotel \/ private room/)).toBeVisible()
  await expect(
    fullStay.getByText(/Evidence: SerpAPI Google Hotels/),
  ).toBeVisible()
  await expect(
    cards.getByText(/The provider identifies this as a private room\./),
  ).toBeVisible()
  await expect(cards.getByText(/private_room_evidence/)).toHaveCount(0)
  await expect(
    fullStay.getByText(
      /Late check-in needs confirmation. Ask the property if it will hold your room./,
    ),
  ).toBeVisible()
  const dateRange = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).formatRange(new Date(start), new Date(end))
  await expect(fullStay.getByText(`Stay: ${dateRange}`)).toBeVisible()
})

test("legacy hotel cards render without unsupported preference claims", async ({
  page,
}) => {
  await page.route("**/agent/prompt/stream", async (route) => {
    const response = await route.fetch()
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    const body = events.map((event) => {
      if (event.type !== "done" || !event.result.travel_result) return event
      const result = event.result.travel_result
      delete result.hotel_check_in_date
      delete result.hotel_check_out_date
      for (const hotel of result.hotels) {
        for (const key of [
          "property_type",
          "room_type",
          "accommodation_evidence_source",
          "accommodation_status",
          "accommodation_reasons",
          "accommodation_evidence",
          "check_in_date",
          "check_out_date",
          "timing_status",
          "timing_reason_codes",
          "timing_message",
          "arrival_at_hotel",
          "provisional",
        ])
          delete hotel[key]
      }
      return event
    })
    await route.fulfill({
      response,
      body: body.map((event) => JSON.stringify(event)).join("\n") + "\n",
    })
  })
  await page.goto("/")
  await send(page, "Plan Dallas to New York")
  await send(page, `${start} to ${end}`)
  const cards = page.getByRole("region", { name: "Travel results" })
  await expect(
    cards.getByText("Accommodation type or room details unverified"),
  ).toHaveCount(0)
  await expect(cards.getByText("Fixture Central Hotel")).toBeVisible()
  await expect(cards.getByText("Room details", { exact: true })).toHaveCount(0)
  await expect(cards.getByText(/private room/i)).toHaveCount(0)
})

test("three requested activities match the response and persisted cards", async ({
  page,
}) => {
  await page.goto("/")
  const result = await send(page, "Find three things to do in Count City")
  expect(result.trip_state).toMatchObject({
    search_type: "activity_only",
    activity_result_count: 3,
  })
  expect(
    result.travel_result.activities.map(
      (activity: { name: string }) => activity.name,
    ),
  ).toEqual([
    "Count City Activity 1",
    "Count City Activity 2",
    "Count City Activity 3",
  ])
  for (let index = 1; index <= 3; index++)
    expect(result.response).toContain(`Count City Activity ${index}`)
  expect(result.response).not.toContain("Count City Activity 4")
  const cards = page.getByRole("region", { name: "Travel results" })
  for (let index = 1; index <= 3; index++)
    await expect(cards.getByText(`Count City Activity ${index}`)).toBeVisible()
  await expect(cards.getByText("Count City Activity 4")).toHaveCount(0)
  await page.reload()
  await page
    .getByRole("button", {
      name: "Count City Activities",
      exact: true,
    })
    .click()
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText("Count City Activity 3"),
  ).toBeVisible()
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText("Count City Activity 4"),
  ).toHaveCount(0)
})

test("flights and hotels only never call or display activities", async ({
  page,
}) => {
  await page.goto("/")
  await send(page, "Plan Dallas to New York flights and hotels only")
  const result = await send(page, `${start} to ${end}`)
  expect(result.trip_state).toMatchObject({
    search_type: "full_trip",
    include_activities: false,
  })
  expect(result.travel_result.activities).toEqual([])
  expect(result.response).not.toContain("Fixture City Museum")
  expect(
    result._events.some(
      (event: { component?: string }) => event.component === "activities",
    ),
  ).toBe(false)
})

test("unknown result versions fall back to the narrative", async ({ page }) => {
  await page.route("**/agent/prompt/stream", async (route) => {
    const response = await route.fetch()
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    await route.fulfill({
      response,
      body:
        events
          .map((event) =>
            event.type === "done" && event.result.travel_result
              ? {
                  ...event,
                  result: {
                    ...event.result,
                    travel_result: {
                      ...event.result.travel_result,
                      version: 2,
                    },
                    response: "A future version result is still readable.",
                  },
                }
              : event,
          )
          .map((event) => JSON.stringify(event))
          .join("\n") + "\n",
    })
  })
  await page.goto("/")
  await send(page, "Plan Dallas to New York")
  await send(page, `${start} to ${end}`)
  await expect(
    page.getByText("A future version result is still readable."),
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "Travel results" }),
  ).toHaveCount(0)
})

test("nearby arrival airports compare real fares and ground distance", async ({
  page,
}) => {
  await page.goto("/")
  const initial = await send(
    page,
    `Flights only from Dallas to SBP ${start} to ${end}`,
  )
  expect(initial.travel_result.kind).toBe("flight_only")
  await expect(
    page.getByRole("button", { name: "Compare nearby arrival airports" }),
  ).toBeVisible()

  const compared = await send(
    page,
    "Can you find cheaper flights to nearby airports to SBP?",
  )
  expect(compared.trip_state.destination).toBe("SBP")
  expect(compared.travel_result).toMatchObject({
    kind: "airport_comparison",
    requested_airport: "SBP",
    requested_fare_usd: 529,
  })
  const lax = compared.travel_result.airport_alternatives.find(
    (option: { arrival_airport: string }) => option.arrival_airport === "LAX",
  )
  expect(lax).toMatchObject({ fare_usd: 300, savings_usd: 229 })
  expect(lax.driving_miles).toBeGreaterThan(0)
  const cards = page.getByRole("region", { name: "Travel results" })
  await expect(cards.getByText(/LAX · Los Angeles/)).toBeVisible()
  await expect(cards.getByText(/driving miles/).first()).toBeVisible()
  await expect(cards.getByText(/lower airfare than SBP/).first()).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /^DFW → SBP\b/ }).click()
  await expect(cards.getByText(/LAX · Los Angeles/)).toBeVisible()
})

test("flight explanation and nearby dates remain grounded after reload", async ({
  page,
}) => {
  await page.goto("/")
  const initial = await send(
    page,
    `Flights only from Dallas to New York ${start} to ${end}`,
  )
  expect(initial.travel_result.kind).toBe("flight_only")
  expect(initial.recommendation.version).toBe(3)
  const response = page.waitForResponse((reply) =>
    reply.url().endsWith("/agent/prompt/stream"),
  )
  await page.getByRole("button", { name: "Compare cheaper dates" }).click()
  const compared = await observedStreamResult(page, await response)
  expect(compared.travel_result.kind).toBe("date_comparison")
  expect(compared.travel_result.base_fare_usd).toBe(240)
  expect(compared.travel_result.date_alternatives).toHaveLength(7)
  expect(compared.trip_state.start_date).toBe(start)
  expect(compared.recommendation).toEqual(initial.recommendation)
  await expect(page.getByText("Nearby travel dates")).toBeVisible()

  const why = await send(page, "Why this flight?")
  expect(why.response).toContain("Option 1")
  expect(why.response).toContain("USD 240.00")
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  await expect(page.getByText("Nearby travel dates")).toBeVisible()
})

test("hotel failure keeps flights and retries hotels after reload", async ({
  page,
}) => {
  const marker = randomUUID()
  await page.setViewportSize({ width: 390, height: 844 })
  const prompt = `Plan Dallas to New York with transient hotel ${marker}`
  await page.goto("/")
  await send(page, prompt)
  const partial = await send(page, `${start} to ${end}`)
  expect(partial.travel_result.kind).toBe("flight_only")
  expect(partial.retry_hotels).toBe(true)
  expect(partial.partial_search.flights).toHaveLength(1)
  await expect(
    page.getByRole("button", { name: "Retry hotels" }),
  ).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const response = page.waitForResponse((reply) =>
    reply.url().endsWith("/agent/prompt/stream"),
  )
  await page.getByRole("button", { name: "Retry hotels" }).click()
  const completed = await observedStreamResult(page, await response)
  expect(completed.travel_result.kind).toBe("full_trip")
  expect(completed.travel_result.total_usd).toBe(540)
  expect(completed.partial_search).toBeNull()
  const regions = page.getByRole("region", { name: /^Travel results/ })
  await expect(regions).toHaveCount(2)
  const names = await regions.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("aria-label")),
  )
  expect(new Set(names).size).toBe(2)
  await expect(page.getByRole("button", { name: "Retry hotels" })).toHaveCount(
    0,
  )
})

test("Stop ignores late hotel results", async ({ page }) => {
  const marker = randomUUID()
  await page.goto("/")
  await send(page, `Plan Dallas to New York with slow hotel ${marker}`)
  await page.getByRole("textbox").fill(`${start} to ${end}`)
  await page.getByRole("textbox").press("Enter")
  await expect(page.getByRole("status")).toContainText("Searching hotels")
  await expect(
    page.getByRole("region", { name: "Travel results" }).getByRole("heading", {
      name: "Fixture Air",
    }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Stop", exact: true }).click()
  await expect(page.getByText("Search stopped.", { exact: true })).toBeVisible()
  await page.waitForTimeout(3500)
  await expect(page.getByText("Fixture Central Hotel")).toHaveCount(0)
})

test("explains a retained trip after reload and does not leak it to a new chat", async ({
  page,
}) => {
  await page.goto("/")
  const prompt = "Plan Dallas to New York"
  await send(page, prompt)
  const found = await send(page, `${start} to ${end}`)
  expect(found.recommendation.version).toBe(2)
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const explained = await send(page, "Why this one?")
  expect(explained.recommendation).toEqual(found.recommendation)
  await expect(page.getByText("Why this trip?", { exact: true })).toBeVisible()
  await expect(
    page.getByText(/prices and availability have not been refreshed/),
  ).toBeVisible()
  await expect(
    page.getByText(/USD 240.00 flight fare \+ USD 300.00 full hotel stay/),
  ).toBeVisible()
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  const empty = await send(page, "Why this trip?")
  expect(empty.recommendation).toBeNull()
  await expect(
    page.getByText(/don't have a saved flight or full-trip recommendation/),
  ).toBeVisible()
})

test("keeps the selected flight while changing only the hotel after reload", async ({
  page,
}) => {
  await page.goto("/")
  await send(page, "Plan Dallas to New York")
  const first = await send(page, `${start} to ${end}`)
  expect(first.recommendation.hotel.name).toBe("Fixture Central Hotel")
  const flightId = first.recommendation.flight.id
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const swapped = await send(page, "Keep the flights, change the hotel")
  expect(swapped.recommendation.flight.id).toBe(flightId)
  expect(swapped.recommendation.hotel.name).toBe("Fixture Riverside Hotel")
  expect(swapped.recommendation.hotel.id).not.toBe(
    first.recommendation.hotel.id,
  )
  await expect(
    page.getByText(/Same flight, different hotel for your dates and travelers/),
  ).toBeVisible()
  await expect(page.getByText(/Activities were not refreshed/)).toBeVisible()
  const explained = await send(page, "Why this one?")
  expect(explained.recommendation.hotel.id).toBe(
    swapped.recommendation.hotel.id,
  )
})

test("clarifies, searches real agents, reloads and corrects the destination", async ({
  page,
}) => {
  await page.goto("/")
  const first = await send(page, "Plan a trip to New York.")
  await expect(page.getByText(/Where will you be flying from/)).toBeVisible()
  await send(page, "Dallas.")
  await expect(
    page.getByText(/What date would you like to leave/),
  ).toBeVisible()
  const result = await send(page, `${start} to ${end}`)
  expect(result.trip_state).toMatchObject({
    origin: "DFW",
    destination: "JFK",
    start_date: start,
    end_date: end,
  })
  await expect(page.getByText(/Fixture Central Hotel/).first()).toBeVisible()
  await expect(page.getByText(/Fixture City Museum/).first()).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const corrected = await send(page, "Actually Boston.")
  expect(corrected.conversation_id).toBe(first.conversation_id)
  expect(corrected.trip_state).toMatchObject({
    origin: "DFW",
    destination: "BOS",
    start_date: start,
    end_date: end,
  })
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText("Fixture Central Hotel", { exact: true })
      .last(),
  ).toBeVisible()
})

test("trip details reflect clarification, and edits require review in the active chat", async ({
  page,
}) => {
  await page.goto("/")
  const summary = page.getByRole("region", { name: "Trip details" })
  const latestResult = page
    .getByRole("region", { name: "Travel results" })
    .last()
  const openTripEditor = async () => {
    const toggle = summary.getByRole("button", { name: "Edit trip" })
    if ((await toggle.getAttribute("aria-expanded")) !== "true")
      await toggle.click()
  }
  let searchRequests = 0
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/agent/prompt/stream")
    )
      searchRequests++
  })
  const first = await send(page, "Flights only to New York")
  await expect(summary).toContainText("Origin not set → JFK")
  await expect(summary).toContainText("Dates not set")
  await openTripEditor()
  await summary.getByRole("button", { name: "Change dates" }).click()
  await summary.getByRole("button", { name: "Cancel" }).click()
  expect(searchRequests).toBe(1)

  await send(page, `Dallas ${start} to ${end}`)
  await expect(latestResult).toContainText("DFW → JFK")
  await openTripEditor()
  await summary.getByRole("button", { name: "Change dates" }).click()
  const dateReview = summary.getByRole("form", { name: "Review dates" })
  await expect(dateReview.getByLabel("Departure")).toHaveValue(start)
  await dateReview.getByRole("button", { name: "Search with changes" }).click()
  await expect(dateReview.getByRole("alert")).toContainText(
    "Choose a different date",
  )
  expect(searchRequests).toBe(2)

  const nextStart = new Date(Date.now() + 61 * 86400000)
    .toISOString()
    .slice(0, 10)
  await dateReview.getByLabel("Departure").fill(nextStart)
  const dateResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/agent/prompt/stream"),
  )
  await dateReview.getByRole("button", { name: "Search with changes" }).click()
  const changed = await observedStreamResult(page, await dateResponse)
  expect(changed.conversation_id).toBe(first.conversation_id)
  expect(changed.trip_state).toMatchObject({
    origin: "DFW",
    destination: "JFK",
    start_date: nextStart,
    end_date: end,
  })

  await openTripEditor()
  await summary.getByRole("button", { name: "Edit travelers" }).click()
  const travelerReview = summary.getByRole("form", { name: "Review travelers" })
  await travelerReview.getByLabel("Adults").fill("2")
  await travelerReview.getByLabel("Children").selectOption("1")
  await travelerReview.getByLabel("Child 1 age").fill("7")
  const partyResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/agent/prompt/stream"),
  )
  await travelerReview
    .getByRole("button", { name: "Search with changes" })
    .click()
  const party = await observedStreamResult(page, await partyResponse)
  expect(party.trip_state).toMatchObject({
    start_date: nextStart,
    adults: 2,
    children: 1,
    children_ages: [7],
  })
  await expect(latestResult).toContainText("2 adults, 1 child")
  expect(searchRequests).toBe(4)

  await openTripEditor()
  await summary.getByRole("button", { name: "Change dates" }).click()
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  await expect(summary).toHaveCount(0)
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  await expect(latestResult).toContainText("2 adults, 1 child")
  await expect(dateReview).toHaveCount(0)
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  await expect(latestResult).toContainText("DFW → JFK")
  await expect(latestResult).toContainText("2 adults, 1 child")
})

test("a late answer stays with its chat and new chats start without trip context", async ({
  page,
}) => {
  await page.goto("/")
  await send(page, "Plan New York.")
  await send(page, "Dallas.")
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  const response = page.waitForResponse((reply) =>
    reply.url().endsWith("/agent/prompt/stream"),
  )
  await page.getByRole("textbox").fill("Plan Tokyo.")
  await page.getByRole("textbox").press("Enter")
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const tokyo = await observedStreamResult(page, await response)
  expect(tokyo.trip_state.destination).toBe("NRT")
  expect(tokyo.trip_state.origin).toBeFalsy()
  await expect(
    page.getByText(/What date would you like to leave/),
  ).toBeVisible()
  await page.getByRole("button", { name: /^NRT\b/ }).click()
  await expect(page.getByText(/Where will you be flying from/)).toBeVisible()
  await expect(page.getByText(/What date would you like to leave/)).toHaveCount(
    0,
  )
})

test("deleting a chat clears the browser and permanently deletes its server memory", async ({
  page,
  request,
}) => {
  await page.goto("/")
  const result = await send(page, "Plan Tokyo.")
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  await page.getByRole("button", { name: /^NRT\b/ }).focus()
  await page.keyboard.press("Tab")
  const menu = page.getByRole("button", { name: "Trip actions: NRT" })
  await expect(menu).toBeFocused()
  await menu.press("Enter")
  const remove = page.getByRole("menuitem", { name: "Delete trip" })
  await expect(remove).toBeFocused()
  await remove.press("Enter")
  const confirmation = page.getByRole("alertdialog", { name: "Delete trip?" })
  await expect(confirmation).toHaveAccessibleDescription(/NRT/)
  await confirmation.getByRole("button", { name: "Delete trip" }).click()
  await expect(page.getByRole("button", { name: "New trip" })).toBeFocused()
  await expect(page.getByRole("button", { name: /^NRT\b/ })).toHaveCount(0)
  await page.reload()
  await expect(page.getByText("No saved trips yet")).toBeVisible()
  const retry = await request.post(`${api}/agent/prompt`, {
    data: {
      prompt: "Dallas",
      conversation_id: result.conversation_id,
      request_id: randomUUID(),
    },
  })
  expect(retry.status()).toBe(409)
})

test("invalid requests are rejected and completed retries return the same turn", async ({
  request,
}) => {
  expect(
    (
      await request.post(`${api}/agent/prompt`, { data: { prompt: " " } })
    ).status(),
  ).toBe(422)
  expect(
    (
      await request.post(`${api}/agent/prompt`, {
        data: { prompt: "Hello", conversation_id: "invalid" },
      })
    ).status(),
  ).toBe(422)
  const data = {
    prompt: "Plan New York",
    conversation_id: randomUUID(),
    request_id: randomUUID(),
  }
  try {
    const [first, overlappingRetry] = await Promise.all([
      request.post(`${api}/agent/prompt`, { data }),
      request.post(`${api}/agent/prompt`, { data }),
    ])
    expect(first.status()).toBe(200)
    expect(overlappingRetry.status()).toBe(200)
    expect(await overlappingRetry.json()).toEqual(await first.json())
    const retry = await request.post(`${api}/agent/prompt`, { data })
    expect(retry.status()).toBe(200)
    expect(await retry.json()).toEqual(await first.json())
    expect(
      (
        await request.post(`${api}/agent/prompt`, {
          data: { ...data, prompt: "Different" },
        })
      ).status(),
    ).toBe(409)
  } finally {
    await request.delete(`${api}/conversations/${data.conversation_id}`)
  }
})

test("budget survives corrections and reload, can be revised and removed", async ({
  page,
}) => {
  await page.goto("/")
  await send(page, "Plan New York. Budget USD 500")
  await send(page, "Dallas.")
  const over = await send(page, `${start} to ${end}`)
  expect(over.budget_assessment).toMatchObject({
    status: "over",
    limit: 500,
    quoted_total: 540,
  })
  await expect(
    page.getByRole("region", { name: "Budget assessment" }).last(),
  ).toContainText("USD 40.00 over")
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  await expect(
    page.getByRole("region", { name: "Budget assessment" }).last(),
  ).toContainText("USD 40.00 over")
  const changed = await send(page, "Actually Boston. Budget USD 600")
  expect(changed.trip_state).toMatchObject({
    origin: "DFW",
    destination: "BOS",
    budget_amount: 600,
  })
  expect(changed.budget_assessment.status).toBe("within")
  await expect(
    page.getByRole("region", { name: "Budget assessment" }).last(),
  ).toContainText("USD 60.00 remaining")
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText("Fixture Central Hotel", { exact: true })
      .last(),
  ).toBeVisible()
  const foreign = await send(page, "Budget EUR 600")
  expect(foreign.budget_assessment).toBeNull()
  await expect(page.getByText(/cannot convert your EUR budget/)).toBeVisible()
  const cleared = await send(page, "Remove budget")
  expect(cleared.trip_state.budget_amount).toBeNull()
  expect(cleared.budget_assessment).toBeNull()
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  const separate = await send(page, "Plan Tokyo.")
  expect(separate.trip_state.budget_amount).toBeNull()
})

test("family counts survive clarification and reload and change quoted totals", async ({
  page,
}) => {
  await page.goto("/")
  const first = await send(
    page,
    `Plan New York from Dallas ${start} to ${end}. 2 adults 1 child 2 rooms. Budget USD 1100`,
  )
  expect(first.response).toMatch(/ages/)
  expect(first.trip_state).toMatchObject({ adults: 2, children: 1, rooms: 2 })
  const ages = await send(page, "Age 7")
  expect(ages.response).toMatch(/supports one room only/)
  expect(ages.trip_state.children_ages).toEqual([7])
  expect(ages.budget_assessment).toBeNull()
  const family = await send(page, "1 room")
  expect(family.budget_assessment).toMatchObject({
    status: "within",
    quoted_total: 1080,
  })
  await expect(
    page
      .getByRole("region", { name: "Travel results" })
      .getByText(/2 adults, 1 child/),
  ).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /^DFW → JFK\b/ }).click()
  const correction = await send(page, "Actually Boston")
  expect(correction.trip_state).toMatchObject({
    destination: "BOS",
    adults: 2,
    children: 1,
    children_ages: [7],
    rooms: 1,
  })
  expect(correction.budget_assessment.quoted_total).toBe(1080)
  const solo = await send(page, "Just me")
  expect(solo.trip_state).toMatchObject({
    adults: 1,
    children: 0,
    children_ages: [],
  })
  expect(solo.budget_assessment.quoted_total).toBe(540)
  await page.getByRole("button", { name: "New trip", exact: true }).click()
  const separate = await send(page, "Plan Tokyo")
  expect(separate.trip_state).toMatchObject({
    adults: 1,
    children: 0,
    children_ages: [],
    rooms: 1,
  })
})

test("past dates and unavailable providers give actionable replies", async ({
  page,
}) => {
  await page.goto("/")
  const invalid = await send(
    page,
    "Hotels only in New York from 2020-01-01 to 2020-01-04",
  )
  expect(invalid.response).toMatch(/past/i)
  const failure = await send(
    page,
    `Hotels only failure from ${start} to ${end}`,
  )
  expect(failure.response).toMatch(
    /unavailable|failed|error|couldn't|could not/i,
  )
  await expect(page.getByRole("textbox")).toBeEnabled()
})

for (const [width, height] of [
  [360, 640],
  [390, 844],
  [1440, 900],
] as const) {
  test(`completed trip keeps the total and actions in view at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await page.goto("/")
    const result = await send(
      page,
      `Plan a trip from Dallas to New York ${start} to ${end} for 2 adults`,
    )
    expect(result.travel_result.kind).toBe("full_trip")
    const total = page.locator("[data-trip-total]")
    await expect(total).toContainText("2 travelers")
    await expect(total).toContainText("$")
    await expect(total).toBeInViewport({ ratio: 1 })
    await expect(
      page.getByRole("heading", { name: "Your trip" }),
    ).toBeInViewport({ ratio: 1 })
    await expect(
      page.getByRole("button", { name: "Trip timeline" }),
    ).toBeInViewport({ ratio: 1 })
    if (width !== 360) return
    await page.setViewportSize({ width: 320, height: 480 })
    await page.getByRole("button", { name: "Edit trip" }).click()
    await page.getByRole("button", { name: "Change dates" }).click()
    const a = await page.getByLabel("Departure", { exact: true }).boundingBox()
    const b = await page.getByLabel("Return", { exact: true }).boundingBox()
    expect(a!.width).toBeGreaterThan(200)
    expect(b!.y).toBeGreaterThan(a!.y)
    await expect(page.getByPlaceholder("Enter amount")).toBeInViewport({
      ratio: 1,
    })
    await expect(
      page.getByRole("button", { name: "Search with changes" }),
    ).toBeInViewport({ ratio: 1 })
  })
}

test("compare stays visible and three flight clocks stay intact", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto("/")
  await send(page, `Find one-way flights from Seattle to Chicago on ${start}`)
  const compare = page.getByRole("button", { name: "Compare flights" })
  await expect(compare).toBeInViewport({ ratio: 1 })
  await compare.click()
  const dialog = page.getByRole("dialog", { name: "Compare flights" })
  await dialog.getByRole("checkbox").nth(2).check()
  const clocks = dialog
    .getByRole("region", { name: "Side-by-side flights" })
    .locator("span")
    .filter({ hasText: /\d+:\d+ (AM|PM)/ })
  await expect(clocks).toHaveCount(6)
  expect(
    await clocks.evaluateAll((nodes) =>
      nodes.every((node) => {
        // Arrow and digit glyphs can use separate fonts on the same line.
        const box = node.getBoundingClientRect()
        const column = node.parentElement!.getBoundingClientRect()
        return (
          box.height <= parseFloat(getComputedStyle(node).lineHeight) + 1 &&
          box.left >= column.left - 1 &&
          box.right <= column.right + 1
        )
      }),
    ),
  ).toBe(true)
})

test("hotel outage offers a fresh attempt with the same prompt", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/")
  const prompt = `Hotels only failure from ${start} to ${end}`
  const request = () =>
    page.waitForRequest((r) => r.url().endsWith("/agent/prompt/stream"))
  const first = request()
  const result = await send(page, prompt)
  expect(result.retry_search).toBe(true)
  expect(result.response).not.toContain("returned quotes")
  const retry = page.getByRole("button", { name: "Retry search" })
  await expect(retry).toBeInViewport({ ratio: 1 })
  const second = request()
  await retry.click()
  const a = (await first).postDataJSON()
  const b = (await second).postDataJSON()
  expect(b.prompt).toBe(prompt)
  expect(b.conversation_id).toBe(a.conversation_id)
  expect(b.request_id).not.toBe(a.request_id)
  await page.getByRole("button", { name: "Edit request" }).click()
  await expect(page.getByRole("textbox")).toHaveValue(prompt)
})
