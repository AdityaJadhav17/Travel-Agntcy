import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import { result } from "./sampleTrip"
import type { TravelResult } from "../src/types/travelResult"

async function search(page: Page, travel_result: TravelResult) {
  const prompts: string[] = []
  await page.route("**/auth/status", (route) =>
    route.fulfill({ json: { authenticated: true } }),
  )
  await page.route("**/agent/prompt/stream", (route) => {
    prompts.push(route.request().postDataJSON().prompt)
    return route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "done",
          result: { response: "Here are your options", travel_result },
        }) + "\n",
    })
  })
  await page.goto("/")
  await page
    .getByRole("textbox")
    .fill("Dallas to San Francisco for three adults")
  await page.getByRole("textbox").press("Enter")
  await expect(
    page.getByRole("region", { name: "Travel results" }),
  ).toBeVisible()
  return prompts
}

test("compare up to three priced flights and save a choice on a small screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const prompts = await search(page, {
    ...result,
    flights: [
      ...result.flights,
      ...["North", "Coast"].map((airline, i) => ({
        ...result.flights[0],
        airline,
        id: airline,
        total_usd: 800 + i * 50,
        stops: 1,
      })),
    ],
  })
  const trigger = page.getByRole("button", {
    name: "Compare flights",
    exact: true,
  })
  await trigger.click()
  const dialog = page.getByRole("dialog", { name: "Compare flights" })
  await expect(dialog.getByRole("status")).toContainText(
    "Day Air arrives 10h earlier and costs $60 more for the party.",
  )
  const checks = dialog.getByRole("checkbox")
  await checks.nth(2).check()
  await expect(checks.last()).toBeDisabled()
  await expect(dialog.getByRole("status")).toContainText("$80")
  await checks.first().uncheck()
  await expect(checks.last()).toBeEnabled()
  await expect(dialog.getByRole("status")).toContainText("$20")
  await dialog.getByRole("button", { name: "Save option" }).first().click()
  await expect(
    dialog.getByRole("button", { name: "Unsave option" }),
  ).toBeVisible()
  await expect(dialog.getByText("Next day · Feb 20")).toBeVisible()
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([])
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  await expect(
    page.getByRole("button", { name: /Saved flights .*Day Air/ }),
  ).toBeVisible()
  expect(prompts).toHaveLength(1)
})

test("sort stays, filter complete totals and preview an itinerary without a new search", async ({
  page,
}) => {
  const hotel = {
    id: "a",
    name: "Park Inn",
    nightly_usd: 100,
    total_usd: 700,
    overall_rating: 4.5,
    location_rating: 4,
  }
  const prompts = await search(page, {
    ...result,
    kind: "full_trip",
    hotels: [
      hotel,
      {
        ...hotel,
        id: "b",
        name: "Bay House",
        overall_rating: 4.2,
        location_rating: 5,
        total_usd: 550,
      },
      { ...hotel, id: "c", name: "No total", total_usd: null },
    ],
    activities: [
      { id: "park", name: "Golden Gate Park", type: "Park", rating: 4.6 },
    ],
  })
  await page.getByLabel("Sort stays").selectOption("total")
  const hotels = page
    .getByRole("article")
    .filter({ hasText: /Park Inn|Bay House|No total/ })
  await expect(hotels.first()).toContainText("Bay House")
  await page.getByLabel("Max stay").fill("600")
  await expect(hotels).toHaveCount(1)
  await page.getByRole("button", { name: "Clear limit" }).click()
  await expect(hotels).toHaveCount(3)
  await page.getByRole("button", { name: "Trip timeline" }).click()
  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByText(/flight arrives after the check-in date/),
  ).toBeVisible()
  await dialog.getByLabel("Hotel option").selectOption("1")
  await dialog.getByLabel("Flight option").selectOption("1")
  await expect(dialog.getByText("Check in · Bay House")).toBeVisible()
  await dialog.getByLabel("Golden Gate Park").fill("2027-03-01")
  await expect(dialog.getByRole("alert")).toBeVisible()
  await dialog.getByLabel("Golden Gate Park").fill("2027-02-21")
  await expect(dialog.getByRole("listitem").nth(2)).toContainText(
    "Golden Gate Park",
  )
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([])
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Trip timeline" }).click()
  await expect(dialog.getByLabel("Golden Gate Park")).toHaveValue("2027-02-21")
  expect(prompts).toHaveLength(1)
})

test("shift the entire stay and review a party budget before sending", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const prompts = await search(page, result)
  await page.getByRole("button", { name: "Edit trip" }).click()
  await page.getByRole("button", { name: "Change dates" }).click()
  await page.getByRole("button", { name: "1 day earlier" }).click()
  await expect(page.getByLabel("Departure")).toHaveValue("2027-02-18")
  await expect(page.getByLabel("Return", { exact: true })).toHaveValue(
    "2027-02-25",
  )
  await page.getByLabel(/Total budget/).fill("740")
  expect(prompts).toHaveLength(1)
  await page.getByRole("button", { name: "Search with changes" }).click()
  await expect
    .poll(() => prompts.at(-1))
    .toContain("2027-02-18 and return 2027-02-25")
  expect(prompts.at(-1)).toContain(
    "budget USD 740 for the whole party for airfare",
  )
})

test("budget-only edits keep the flight and validate the party limit", async ({
  page,
}) => {
  const prompts = await search(page, result)
  await page.getByRole("button", { name: "Edit trip" }).click()
  await page.getByRole("button", { name: "Set budget" }).click()
  const amount = page.getByLabel(/Total budget/)
  await amount.fill("-1")
  await page.getByRole("button", { name: "Search with changes" }).click()
  await expect(amount).toBeVisible()
  expect(prompts).toHaveLength(1)
  await amount.fill("825.50")
  await page.getByRole("button", { name: "Search with changes" }).click()
  await expect
    .poll(() => prompts.at(-1))
    .toContain("budget USD 825.50 for the whole party for airfare")
  expect(prompts.at(-1)).toContain("Keep all other trip details")
})
