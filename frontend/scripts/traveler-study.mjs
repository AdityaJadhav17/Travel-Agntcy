import { chromium } from "@playwright/test"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const frontend = fileURLToPath(new URL("../", import.meta.url))
const participant = process.argv[2]
const smoke = participant === "pilot"
if (!smoke && !/^P[1-5]$/.test(participant ?? "")) {
  throw new Error("Choose P1 through P5, or pilot for the automated rehearsal.")
}
const context = await chromium.launchPersistentContext(
  smoke
    ? ""
    : path.resolve(frontend, "../.runtime/traveler-study", participant),
  {
    channel: "chrome",
    headless: smoke,
    viewport: { width: 1280, height: 850 },
  },
)
const origin = "http://127.0.0.1:4189"
const departure = "2027-02-19"
const returning = "2027-02-26"
function quote(id, airline, fare, leaves, arrives) {
  return {
    id,
    airline,
    total_usd: fare,
    price_scope: "requested_party",
    stops: 0,
    departure_airport: "DFW",
    arrival_airport: "SFO",
    departure_time: departure + " " + leaves,
    arrival_time: arrives,
    return_flight: {
      airline,
      stops: 0,
      departure_airport: "SFO",
      arrival_airport: "DFW",
      departure_time: returning + " 13:00",
      arrival_time: returning + " 18:20",
    },
  }
}
const options = [
  quote("late", "Valley Air", 720, "23:00", "2027-02-20 00:50"),
  quote("early", "Day Air", 780, "13:00", departure + " 14:50"),
]
const types = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
}
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url())
  if (url.origin !== origin) return route.abort()
  const api = url.pathname.replace(/^\/api/, "")
  if (api === "/auth/status")
    return route.fulfill({ json: { authenticated: true } })
  if (api === "/flights/recheck")
    return route.fulfill({
      json: {
        checked_at: new Date().toISOString(),
        flights: options.map((o) => ({ ...o, total_usd: o.total_usd + 36 })),
      },
    })
  if (api === "/agent/prompt/stream") {
    const { prompt, conversation_id } = route.request().postDataJSON()
    const tokyo = /tokyo|haneda|hnd|retry flights/i.test(prompt)
    const retry = /^retry flights/i.test(prompt)
    const outbound = tokyo ? "SFO" : "DFW",
      inbound = tokyo ? "HND" : "SFO"
    const tokyoOption = {
      ...options[0],
      airline: "Pacific Air",
      departure_airport: outbound,
      arrival_airport: inbound,
      arrival_time: "2027-02-21 04:00",
      return_flight: {
        ...options[0].return_flight,
        airline: "Pacific Air",
        departure_airport: inbound,
        arrival_airport: outbound,
        arrival_time: returning + " 06:00",
      },
      total_usd: 2160,
    }
    const result = {
      version: 1,
      kind: "flight_only",
      origin: outbound,
      destination: inbound,
      start_date: departure,
      end_date: returning,
      searched_at: new Date().toISOString(),
      adults: 3,
      children: 0,
      rooms: 1,
      is_one_way: false,
      hotels: [],
      activities: [],
      total_usd: null,
      notice: "",
      flights: tokyo ? (retry ? [tokyoOption] : []) : options,
      incomplete_flight_count: tokyo && !retry ? 1 : 0,
      incomplete_flights:
        tokyo && !retry
          ? [{ ...tokyoOption, return_flight: null, total_usd: null }]
          : [],
    }
    return route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "done",
          result: {
            conversation_id,
            response: "Flight search results",
            travel_result: result,
          },
        }) + "\n",
    })
  }
  if (url.pathname.startsWith("/api/"))
    return route.fulfill({ status: 404, body: "" })
  const asset = url.pathname === "/" ? "index.html" : url.pathname.slice(1)
  try {
    const body = await readFile(path.join(frontend, "dist", asset))
    return route.fulfill({
      body,
      contentType: types[path.extname(asset)] || "application/octet-stream",
    })
  } catch {
    return route.fulfill({ status: 404, body: "" })
  }
})
const page = context.pages()[0] || (await context.newPage())
await page.goto(origin)
if (smoke) {
  try {
    const send = async (prompt) => {
      await page.locator("textarea:visible").fill(prompt)
      await page
        .getByRole("button", { name: "Send message", exact: true })
        .click()
    }
    await send("Dallas to San Francisco for three adults")
    await page
      .getByRole("article")
      .filter({ hasText: "Day Air" })
      .getByRole("button", { name: "Save option", exact: true })
      .click()
    await page.getByRole("button", { name: "New trip", exact: true }).click()
    await send("San Francisco to Tokyo for three adults")
    await page
      .getByRole("button", { name: "Retry flights", exact: true })
      .click()
    await page
      .getByRole("heading", { name: "Pacific Air", exact: true })
      .waitFor()
    await page.reload()
    await page.getByRole("button", { name: /^DFW → SFO\b/ }).click()
    await page.getByText("Saved flights (1)", { exact: true }).click()
    await page.getByRole("button", { name: "Check current fare" }).click()
    await page.getByText("Current fare $816", { exact: true }).waitFor()
    console.log(
      "Pilot passed: choose, save, switch, retry, reload, recover and recheck.",
    )
  } finally {
    await context.close()
  }
}
