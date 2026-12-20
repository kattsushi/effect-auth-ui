import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: account identity spacing and menu alignment`, async ({ page }) => {
    const origin = `https://${host}:${port + 235}`
    const auth = createCombinedHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 235, auth.fetch, name, "auto")
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.setExtraHTTPHeaders({ "Accept-Language": "en" })
      await page.goto(origin)
      const full = page.locator(".account-home").getByRole("button", { name: "Account menu" })
      await full.click()
      await page.getByRole("menuitem", { name: "Sign Up", exact: true }).click()
      await expect(page).toHaveURL(origin + "/auth/sign-up")
      const email = "identity@example.test"
      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill(email)
        const input = page.getByLabel("Password", { exact: true })
        await input.fill(password)
        await input.press("Enter")
      }
      await page.getByLabel("Display name").fill("Alex Demo")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      const selector = page.getByRole("banner").getByRole("button", { name: /Alex Demo/ })
      await expect(selector).toBeVisible()
      const trigger = await selector.boundingBox()
      const avatar = await selector.locator(":scope > :first-child").boundingBox()
      const label = await selector.getByText("Alex Demo", { exact: true }).boundingBox()
      expect(avatar.y - trigger.y).toBeGreaterThanOrEqual(8)
      expect(trigger.y + trigger.height - avatar.y - avatar.height).toBeGreaterThanOrEqual(8)
      expect(label.x - avatar.x - avatar.width).toBeGreaterThanOrEqual(6)
      await page.goto(origin)
      async function checkIdentity(container) {
        const title = await container.getByText("Alex Demo", { exact: true }).boundingBox()
        const subtitle = await container.getByText(email, { exact: true }).boundingBox()
        expect(subtitle.y - title.y - title.height).toBeGreaterThanOrEqual(1.5)
        expect(subtitle.x).toBeCloseTo(title.x, 0)
        return subtitle
      }
      const subtitle = await checkIdentity(full)
      const chevron = await full.locator(":scope > [aria-hidden=true]:last-child").boundingBox()
      expect(chevron.x - subtitle.x - subtitle.width).toBeGreaterThanOrEqual(6)
      await full.click()
      const menu = page.getByRole("menu")
      await expect(menu.getByRole("menuitem", { name: "Administration" })).toBeVisible()
      await expect(menu.getByRole("menuitem", { name: "Organizations" })).toHaveCount(0)
      // Measure the settled menu, not its opening scale transform.
      await menu.evaluate(async (node) => {
        await Promise.all(
          node.getAnimations({ subtree: true }).map((animation) => animation.finished),
        )
      })
      await checkIdentity(menu)
      if (name === "example-effectcn") {
        const tabs = menu.getByRole("tablist", { name: "Theme" })
        await expect(tabs.getByRole("tab")).toHaveCount(3)
        const settings = menu.getByRole("menuitem", { name: "Settings" })
        await menu.evaluate(async (element) => {
          await Promise.all(
            element.getAnimations({ subtree: true }).map((animation) => animation.finished),
          )
        })
        const row = await settings.boundingBox()
        const list = await tabs.boundingBox()
        const icon = await settings.locator("svg").boundingBox()
        const palette = await menu.getByText("Theme", { exact: true }).locator("svg").boundingBox()
        expect(Math.abs(palette.x - icon.x)).toBeLessThan(1)
        expect(Math.abs(row.x + row.width - list.x - list.width - (icon.x - row.x))).toBeLessThan(1)
        expect(Math.abs(palette.y + palette.height / 2 - list.y - list.height / 2)).toBeLessThan(1)
      }
      await page.keyboard.press("Escape")
      await page
        .getByRole("banner")
        .getByRole("button", { name: /Alex Demo/ })
        .click()
      await page.getByRole("menuitem", { name: "Create organization" }).click()
      await expect(page).toHaveURL(origin + "/settings/organizations#create")
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
