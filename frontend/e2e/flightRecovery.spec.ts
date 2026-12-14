import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import type { FlightCard, TravelResult } from "../src/types/travelResult"

const departure = new Date(Date.now() + 60 * 86400000)
  .toISOString()
  .slice(0, 10)
const returning = new Date(Date.now() + 65 * 86400000)
  .toISOString()
  .slice(0, 10)
const savedAt = "2026-11-18T20:15:00Z"
const currentAt = "2026-11-18T22:30:00Z"

const savedQuote: FlightCard = {
  id: "saved-quote",
  airline: "Original Air",
  total_usd: 413,
  price_scope: "requested_party",
  departure_time: `${departure} 08:30`,
  arrival_time: `${departure} 17:00`,
  departure_airport: "SFO",
  arrival_airport: "JFK",
  stops: 1,
  connections: [{ airport: "ORD", duration_minutes: 55 }],
  return_flight: {
    airline: "Original Air",
    departure_time: `${returning} 16:00`,
    arrival_time: `${returning} 19:30`,
    departure_airport: "JFK",
    arrival_airport: "SFO",
    stops: 0,
  },
}

const originalResult: TravelResult = {
  version: 1,
  kind: "flight_only",
  searched_at: savedAt,
  origin: "SFO",
  destination: "JFK",
  origin_airport: "SFO",
  destination_airport: "JFK",
  start_date: departure,
  end_date: returning,
  adults: 2,
  children: 1,
  children_ages: [8],
  rooms: 1,
  is_one_way: false,
  flights: [savedQuote],
  hotels: [],
  activities: [],
  total_usd: null,
  notice: "",
}

async function seedTrip(page: Page, tripId: string, result: TravelResult) {
  await page.route("**/auth/status", (route) =>
    route.fulfill({ json: { authenticated: true } }),
  )
  await page.addInitScript(
    ({ tripId, result }) => {
      const key = "travel_chat_history"
      if (localStorage.getItem(key)) return
      localStorage.setItem(
        key,
        JSON.stringify([
          {
            id: tripId,
            conversationId: tripId,
            timestamp: new Date().toISOString(),
            title: "New York trip",
            messages: [
              {
                role: "assistant",
                content: "Flight search results",
                travel_result: result,
              },
            ],
          },
        ]),
      )
    },
    { tripId, result },
  )
}

function tripButton(page: Page) {
  return page
    .getByRole("navigation", { name: "Recent trips" })
    .getByRole("button", { name: /^SFO → JFK\b/ })
}

async function expectGoogleFlightsHandoff(link: Locator) {
  await expect(link).toBeVisible()
  const url = new URL((await link.getAttribute("href")) ?? "")
  expect(url.origin + url.pathname).toBe(
    "https://www.google.com/travel/flights",
  )
  const search = url.searchParams.get("q")
  for (const part of [
    "SFO",
    "JFK",
    departure,
    returning,
    "2 adults",
    "1 child",
  ])
    expect(search).toContain(part)
}

test("checking a saved fare uses its original search, retries, and keeps the original quote", async ({
  page,
}) => {
  const tripId = randomUUID()
  await seedTrip(page, tripId, originalResult)
  await page.route("**/agent/prompt/stream", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "done",
          result: {
            conversation_id: tripId,
            response: "Flights for the updated trip",
            travel_result: {
              ...originalResult,
              destination: "BOS",
              destination_airport: "BOS",
              flights: [
                {
                  ...savedQuote,
                  id: "updated-search",
                  airline: "Updated Air",
                  arrival_airport: "BOS",
                },
              ],
              adults: 1,
              children: 0,
              children_ages: [],
            },
          },
        }) + "\n",
    }),
  )
  const rechecks: unknown[] = []
  const wrongConnection = {
    ...savedQuote,
    total_usd: 315,
    connections: [{ airport: "DFW", duration_minutes: 55 }],
  }
  const wrongBasis = {
    ...savedQuote,
    id: "per-traveler-quote",
    total_usd: 159,
    price_scope: "per_traveler",
  }
  const newQuote = { ...savedQuote, id: "new-quote", total_usd: 487 }
  await page.route("**/flights/recheck", async (route) => {
    expect(route.request().method()).toBe("POST")
    const request = route.request().postDataJSON()
    rechecks.push(request)
    if (rechecks.length === 1) {
      await route.fulfill({ status: 503, json: { detail: "Unavailable" } })
      return
    }
    await route.fulfill({
      json: {
        checked_at: currentAt,
        flights:
          rechecks.length === 2
            ? [wrongConnection, wrongBasis, newQuote]
            : [wrongConnection, wrongBasis],
      },
    })
  })

  await page.goto("/")
  await tripButton(page).click()
  await page.getByRole("button", { name: "Save option", exact: true }).click()
  const storageKey = `travel_saved_flights_v1:${tripId}`
  const savedRecord = await page.evaluate(
    (key) => localStorage.getItem(key),
    storageKey,
  )
  expect(savedRecord).toBeTruthy()
  await page.getByRole("textbox").fill("Actually Boston, just me")
  await page.getByRole("textbox").press("Enter")
  await expect(page.getByRole("heading", { name: "Updated Air" })).toBeVisible()

  const savedEntry = page.getByText("Saved flights (1)", { exact: true })
  await savedEntry.click()
  const saved = page.getByRole("region", { name: "Saved flights" })
  const check = saved.getByRole("button", { name: "Check current fare" })
  await check.click()
  await expect(
    saved.getByText("Fare check failed. Please try again."),
  ).toBeVisible()
  await expect(saved.getByText("Quoted $413", { exact: true })).toBeVisible()
  await saved.getByRole("button", { name: "Retry fare check" }).click()
  await expect(saved.getByText(/Current fare \$487/)).toBeVisible()
  await expect(saved.getByText("Up $74 from your saved fare")).toBeVisible()
  await expect(saved.getByText(/Current fare \$315/)).toHaveCount(0)
  await expect(saved.locator(`time[datetime="${currentAt}"]`)).toBeVisible()

  await check.click()
  await expect(
    saved.getByText(/Could not confirm this saved itinerary/),
  ).toBeVisible()
  await expect(saved.getByText(/Current fare \$/)).toHaveCount(0)
  await expectGoogleFlightsHandoff(
    saved.getByRole("link", { name: "Search on Google Flights" }),
  )
  expect(rechecks).toHaveLength(3)
  for (const payload of rechecks)
    expect(payload).toMatchObject({
      origin: "SFO",
      destination: "JFK",
      departure_date: departure,
      return_date: returning,
      adults: 2,
      children: 1,
      children_ages: [8],
      outbound: {
        departure_airport: "SFO",
        arrival_airport: "JFK",
        departure_time: savedQuote.departure_time,
        connections: savedQuote.connections,
      },
      returned: savedQuote.return_flight,
    })
  expect(
    await page.evaluate((key) => localStorage.getItem(key), storageKey),
  ).toBe(savedRecord)
  await expect(saved.locator(`time[datetime="${savedAt}"]`)).toBeVisible()
})

test("all-incomplete round-trip quotes offer a same-trip retry and prefilled Google Flights search", async ({
  page,
}) => {
  const tripId = randomUUID()
  await seedTrip(page, tripId, {
    ...originalResult,
    flights: [],
    incomplete_flights: [{ ...savedQuote, return_flight: null }],
    incomplete_flight_count: 1,
  })
  const retries: unknown[] = []
  await page.route("**/agent/prompt/stream", async (route) => {
    retries.push(route.request().postDataJSON())
    await route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "done",
          result: {
            conversation_id: tripId,
            response: "A complete itinerary is available",
            travel_result: {
              ...originalResult,
              searched_at: currentAt,
              flights: [{ ...savedQuote, airline: "Recovered Air" }],
            },
          },
        }) + "\n",
    })
  })

  await page.goto("/")
  await tripButton(page).click()
  const results = page.getByRole("region", { name: "Travel results" })
  await expect(results.getByText("No complete round-trip quotes")).toBeVisible()
  await expect(
    results.getByRole("button", { name: "Save option" }),
  ).toHaveCount(0)
  await expectGoogleFlightsHandoff(
    results.getByRole("link", { name: "Search on Google Flights" }),
  )
  expect(retries).toHaveLength(0)

  await results
    .getByRole("button", { name: "Retry flights", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Recovered Air" }),
  ).toBeVisible()
  expect(retries).toMatchObject([
    { prompt: "Retry flights", conversation_id: tripId },
  ])
  await page.reload()
  await tripButton(page).click()
  await expect(
    page.getByRole("heading", { name: "Recovered Air" }),
  ).toBeVisible()
})
