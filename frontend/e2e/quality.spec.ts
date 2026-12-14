import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { result } from "./sampleTrip"

async function inspect(page: Page, name: string) {
  await expect(page.locator("body")).not.toHaveClass(/theme-switching/)
  const { violations } = await new AxeBuilder({ page }).analyze()
  if (violations.length) {
    await test.info().attach(name + "-axe.json", {
      body: JSON.stringify(violations, null, 2),
      contentType: "application/json",
    })
  }
  expect
    .soft(
      violations.map((v) => [v.id, v.help, v.nodes.map((n) => n.target)]),
      name,
    )
    .toEqual([])
  // Rasterization is only compared in the pinned Linux Chromium environment.
  if (process.platform === "linux" && test.info().project.name === "chromium") {
    await expect.soft(page).toHaveScreenshot(name + ".png", {
      animations: "disabled",
      caret: "hide",
      maxDiffPixels: 80,
    })
  }
}

test.use({ reducedMotion: "reduce", timezoneId: "UTC", locale: "en-US" })

for (const [theme, width, height] of [
  ["dark", 1280, 850],
  ["light", 375, 667],
] as const) {
  test("visual and accessibility checks in " + theme, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.clock.setFixedTime(new Date("2027-01-01T10:02:00Z"))
    await page.addInitScript(
      (value) => localStorage.setItem("theme", value),
      theme,
    )
    await page.route("**/auth/status", (route) =>
      route.fulfill({ json: { authenticated: true } }),
    )
    await page.route("**/agent/prompt/stream", (route) =>
      route.fulfill({
        contentType: "application/x-ndjson",
        body:
          JSON.stringify({
            type: "done",
            result: { response: "Available flights", travel_result: result },
          }) + "\n",
      }),
    )
    await page.goto("/")
    await expect(
      page.getByRole("heading", { name: "Plan a trip" }),
    ).toBeVisible()
    await inspect(page, theme + "-planner")
    const input = page.getByRole("textbox")
    await input.fill("Dallas to San Francisco for three adults")
    await input.press("Enter")
    await expect(
      page.getByRole("heading", { name: "Valley Air" }),
    ).toBeVisible()
    await inspect(page, theme + "-flights")
    if (width < 768) {
      await page.setViewportSize({ width: 360, height: 640 })
      const first = page.getByRole("article").first()
      const airline = await first
        .getByRole("heading", { name: "Valley Air" })
        .boundingBox()
      const price = await first.getByText("$720", { exact: true }).boundingBox()
      if (!airline || !price) throw new Error("Missing airline or price")
      expect(price.x).toBeGreaterThanOrEqual(airline.x + airline.width)
      expect(Math.abs(price.y - airline.y)).toBeLessThan(airline.height)
      expect(
        await first.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true)
      await expect(first.getByText("Next day · Feb 20")).toBeInViewport({
        ratio: 1,
      })
      await expect(page.getByText("$60 above lowest")).toBeVisible()
      await page.getByLabel("Sort by").selectOption("arrival")
      await expect(first).toContainText("Day Air")
      await page.getByLabel("Sort by").selectOption("original")
      await expect(first).toContainText("Valley Air")
      await page.setViewportSize({ width, height })
      await page.getByRole("button", { name: "Edit trip" }).click()
      await page.getByRole("button", { name: "Change dates" }).click()
      await expect(page.getByLabel("Departure")).toBeVisible()
      await inspect(page, theme + "-editor")
    }
  })
}
