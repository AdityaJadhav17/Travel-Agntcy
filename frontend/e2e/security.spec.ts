import { test, expect } from "@playwright/test"

test("local access key unlocks the travel app without being persisted", async ({
  page,
  browserName,
}) => {
  let authenticated = false
  let submittedKey = ""
  await page.route("**/api/auth/status", async (route) => {
    // WebKit adds Cookie after Playwright's interception point.
    const request = route.request()
    const hasSession =
      browserName === "webkit"
        ? (await page.context().cookies(request.url())).some(
            (cookie) =>
              cookie.name === "local_session" &&
              cookie.value === "fixture" &&
              cookie.httpOnly,
          )
        : (await request.headerValue("cookie"))?.includes(
            "local_session=fixture",
          )
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ authenticated: authenticated && !!hasSession }),
    })
  })
  await page.route("**/api/auth/login", async (route) => {
    submittedKey = route.request().postDataJSON().access_key
    authenticated = submittedKey === "local-test-key"
    await route.fulfill({
      status: authenticated ? 200 : 401,
      contentType: "application/json",
      headers: authenticated
        ? {
            "Set-Cookie":
              "local_session=fixture; HttpOnly; SameSite=Lax; Path=/",
          }
        : undefined,
      body: JSON.stringify({ success: authenticated }),
    })
  })
  await page.route("**/api/auth/logout", async (route) => {
    authenticated = false
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "Set-Cookie":
          "local_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
      },
      body: JSON.stringify({ success: true }),
    })
  })

  await page.goto("/")
  await expect(
    page.getByRole("heading", { name: "Unlock Travel AGNTCY" }),
  ).toBeVisible()
  await expect(page.getByText(/provider API keys/i)).toBeVisible()

  const keyField = page.getByLabel("Local access key")
  await expect(keyField).toHaveAccessibleDescription(
    /\.runtime\/local-access-key\.txt.*TRAVEL_ACCESS_KEY/,
  )
  await keyField.fill("local-test-key")
  await page.getByRole("button", { name: "Unlock app" }).click()
  await expect(page.getByRole("heading", { name: "Plan a trip" })).toBeVisible()
  expect(submittedKey).toBe("local-test-key")
  const browserStorage = await page.evaluate(() =>
    JSON.stringify({ local: localStorage, session: sessionStorage }),
  )
  expect(browserStorage).not.toContain("local-test-key")

  await page.reload()
  await expect(page.getByRole("heading", { name: "Plan a trip" })).toBeVisible()
  const other = await page.context().newPage()
  await other.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { authenticated: true } }),
  )
  await other.goto("/")
  await expect(
    other.getByRole("heading", { name: "Plan a trip" }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Utilities" }).click()
  await page.getByRole("menuitem", { name: "Sign out" }).click()
  await expect(page.getByLabel("Local access key")).toBeVisible()
  await expect(other.getByLabel("Local access key")).toBeVisible()
  await other.close()
})

test("login errors explain wrong keys, throttling, and paused access", async ({
  page,
}) => {
  let status = 401
  await page.route("**/api/auth/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ authenticated: false }),
    })
  })
  await page.route("**/api/auth/login", async (route) => {
    await route.fulfill({ status, contentType: "application/json", body: "{}" })
  })

  await page.goto("/")
  const keyField = page.getByLabel("Local access key")
  await keyField.fill("incorrect")
  await page.getByRole("button", { name: "Unlock app" }).click()
  await expect(page.getByRole("alert")).toContainText("did not unlock")

  status = 429
  await page.getByRole("button", { name: "Unlock app" }).click()
  await expect(page.getByRole("alert")).toContainText("Too many attempts")

  status = 503
  await page.getByRole("button", { name: "Unlock app" }).click()
  await expect(page.getByRole("alert")).toContainText("temporarily paused")
})

test("auth status network errors fail closed and can be retried", async ({
  page,
}) => {
  let online = false
  await page.route("**/api/auth/status", async (route) => {
    if (!online) {
      await route.abort()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ authenticated: false }),
    })
  })

  await page.goto("/")
  await expect(page.getByRole("alert")).toContainText("Could not check access")
  await expect(page.getByLabel("Local access key")).not.toBeVisible()
  online = true
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.getByLabel("Local access key")).toBeVisible()
})

test("named accounts isolate browser history and bind requests to the active account", async ({
  page,
}) => {
  let account = "sam"
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { authenticated: true, account } }),
  )
  await page.goto("/")
  const request = page.waitForRequest((req) =>
    req.url().endsWith("/agent/prompt/stream"),
  )
  await page.getByRole("textbox").fill("Plan a trip to Seattle")
  await page.getByRole("textbox").press("Enter")
  expect(await (await request).headerValue("x-travel-account")).toBe("sam")
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem("travel:sam:travel_chat_history"),
      ),
    )
    .toContain("Plan a trip to Seattle")
  account = "owner"
  await page.reload()
  await expect(page.getByRole("heading", { name: "Plan a trip" })).toBeVisible()
  await expect(page.getByText("Plan a trip to Seattle")).toHaveCount(0)
})
