import { expect, test, type Page } from "@playwright/test"

async function submit(page: Page, prompt: string) {
  const composer = page.getByRole("textbox")
  await composer.fill(prompt)
  await composer.press("Enter")
}

test("trip search matches original requests and dates and respects desktop sidebar preference", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "travel_chat_history",
      JSON.stringify(
        ["Boston", "Seattle", "Denver"].map((city, i) => ({
          id: "trip-" + i,
          title: "Trip " + i,
          timestamp: new Date().toISOString(),
          messages: [
            { role: "user", content: "Find a flight to " + city },
            {
              role: "assistant",
              content: "Results for " + city,
              trip_state: {
                origin: "DFW",
                destination: ["BOS", "SEA", "DEN"][i],
                search_type: "flight_only",
                start_date: "2027-03-01",
              },
            },
          ],
        })),
      ),
    )
  })
  await page.goto("/")
  const search = page.getByRole("searchbox", { name: "Search trips" })
  await search.fill("missing")
  await expect(page.getByText(/No matching trips/)).toBeVisible()
  await search.press("Escape")
  await expect(search).toBeFocused()
  await expect(search).toHaveValue("")
  await search.fill("boston Mar")
  await search.press("Enter")
  await expect(page.getByText("Results for Boston")).toBeVisible()
  await expect(search).toHaveValue("")
  await page.getByRole("button", { name: "Close sidebar" }).click()
  await page.reload()
  await expect(search).toBeHidden()
  await page.setViewportSize({ width: 375, height: 667 })
  const toggle = page.getByRole("button", { name: "Open sidebar" })
  await toggle.click()
  await search.fill("sea")
  await search.press("Escape")
  await expect(search).toBeVisible()
  await expect(search).toHaveValue("")
  await search.fill("DEN")
  await search.press("Enter")
  await expect(toggle).toBeFocused()
  await expect(page.getByText("Results for Denver")).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 800 })
  await expect(toggle).toBeVisible()
})

test("rate limit survives reload and a retry preserves the request and the new draft", async ({
  page,
}) => {
  await page.clock.install()
  const requests: unknown[] = []
  await page.route("**/agent/prompt/stream", (route) => {
    requests.push(route.request().postDataJSON())
    return requests.length === 1
      ? route.fulfill({ status: 429, headers: { "Retry-After": "120" } })
      : route.fulfill({
          body:
            JSON.stringify({
              type: "done",
              result: { response: "Recovered flights" },
            }) + "\n",
        })
  })
  await page.goto("/")
  await submit(page, "Find my flights")
  const wait = page.getByRole("button", { name: /Retry after/ })
  await expect(wait).toBeDisabled()
  await page.reload()
  await page
    .getByRole("button", { name: "Find my flights", exact: true })
    .click()
  await expect(wait).toBeDisabled()
  await page.clock.fastForward(121000)
  const composer = page.getByRole("textbox")
  await composer.fill("A different request")
  await page.getByRole("button", { name: "Continue draft" }).click()
  await expect(composer).toBeFocused()
  await page.getByRole("button", { name: "Retry search" }).click()
  await expect(page.getByText("Recovered flights")).toBeVisible()
  await expect(composer).toHaveValue("A different request")
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual(requests[0])
})

test("edit a rejected request without resending it or losing the trip", async ({
  page,
}) => {
  const calls: Array<{
    request_id: string
    conversation_id: string
    prompt: string
  }> = []
  await page.route("**/agent/prompt/stream", (route) => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({ status: calls.length === 1 ? 422 : 503 })
  })
  await page.goto("/")
  await submit(page, "Fly tomorrow")
  await expect(page.getByText(/Check your route/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Retry search" })).toHaveCount(
    0,
  )
  await page.getByRole("button", { name: "Edit request" }).click()
  const composer = page.getByRole("textbox")
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue("Fly tomorrow")
  expect(calls).toHaveLength(1)
  await submit(page, "Fly tomorrow to Boston")
  await expect(page.getByRole("button", { name: "Retry search" })).toBeVisible()
  expect(calls[0].request_id).not.toBe(calls[1].request_id)
  expect(calls[0].conversation_id).toBe(calls[1].conversation_id)
})

test("storage failure can be retried without rerunning the search", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (
        key === "travel_chat_history" &&
        !sessionStorage.getItem("allow-save")
      )
        throw new DOMException("full", "QuotaExceededError")
      write.call(this, key, value)
    }
  })
  let requests = 0
  await page.route("**/agent/prompt/stream", (route) => {
    requests++
    return route.fulfill({
      body:
        JSON.stringify({
          type: "done",
          result: { response: "Search completed" },
        }) + "\n",
    })
  })
  await page.goto("/")
  await submit(page, "Plan Seattle")
  await expect(page.getByText("Search completed")).toBeVisible()
  const retry = page.getByRole("button", { name: "Retry saving" })
  await expect(retry).toBeVisible()
  await page.evaluate(() => sessionStorage.setItem("allow-save", "1"))
  await retry.click()
  await expect(retry).toHaveCount(0)
  await page.reload()
  await page.getByRole("button", { name: "Plan Seattle", exact: true }).click()
  await expect(page.getByText("Search completed")).toBeVisible()
  expect(requests).toBe(1)
})

test("malformed history is preserved and identified before searching", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("travel_chat_history", "{bad"),
  )
  await page.goto("/")
  await expect(page.getByText(/Some trips could not be read/)).toBeVisible()
  expect(
    await page.evaluate(() => localStorage.getItem("travel_chat_history")),
  ).toBe("{bad")
})
