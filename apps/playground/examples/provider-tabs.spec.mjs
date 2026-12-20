import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: provider tabs keep page routes, panels and keyboard selection in sync`, async ({
    page,
  }) => {
    const origin = `https://${host}:${port + 260}`
    const auth = createCombinedHandler({
      origin,
      filename: ":memory:",
      organizationOptions: { allowSlug: true },
    })
    const server = await serve(port + 260, auth.fetch, name, "en")
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(origin + "/auth/sign-up")
      await page.getByRole("banner").getByRole("button", { name: "Account menu" }).click()
      const theme = page.getByRole("tablist", { name: "Theme" })
      await theme.getByRole("tab", { name: "System" }).press("ArrowRight")
      const light = theme.getByRole("tab", { name: "Light", selected: true })
      await expect(light).toBeFocused()
      expect((await light.boundingBox()).width).toBeLessThanOrEqual(44)
      await page.keyboard.press("Escape")

      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill("tabs@example.test")
        const field = page.getByLabel("Password", { exact: true })
        await field.fill(password)
        await field.press("Enter")
      }
      await page.getByLabel("Display name").fill("Alex Demo")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      const checkTabs = async (label, current) => {
        const list = page.getByRole("tablist", { name: label, exact: true })
        const selected = list.getByRole("tab", { name: current, selected: true })
        await expect(selected).toBeVisible()
        const panel = page.getByRole("tabpanel", { name: current, exact: true })
        await expect(panel).toHaveAttribute("aria-owns", "app")
        await expect(selected).toHaveAttribute("aria-controls", await panel.getAttribute("id"))
        if (label === "Settings")
          await expect(selected.locator('svg[aria-hidden="true"]')).toBeVisible()
        if (name === "example-effectcn") {
          await expect(list).toHaveAttribute("data-variant", "segmented")
          await expect(selected.locator('svg[aria-hidden="true"]')).toHaveCount(1)
        } else {
          await expect(selected).toHaveCSS("border-style", "solid")
          await expect(selected).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
        }
        return list
      }
      const settings = await checkTabs("Settings", "Account")
      for (const section of ["Account", "Security", "Organizations"]) {
        const tab = settings.getByRole("tab", { name: section, exact: true })
        await expect(tab.locator('svg[aria-hidden="true"]')).toBeVisible()
      }
      await settings.getByRole("tab", { name: "Account" }).press("ArrowRight")
      await expect(settings.getByRole("tab", { name: "Security" })).toBeFocused()
      await expect(page).toHaveURL(origin + "/settings/account")
      await page.keyboard.press("Enter")
      await expect(page).toHaveURL(origin + "/settings/security")
      await checkTabs("Settings", "Security")
      await settings.getByRole("tab", { name: "Organizations" }).click()
      await expect(page).toHaveURL(origin + "/settings/organizations")
      await checkTabs("Settings", "Organizations")
      await page
        .locator("#app")
        .getByRole("button", { name: "Create organization", exact: true })
        .click()
      await page.getByLabel("Organization name").fill("Studio")
      await page
        .getByRole("form", { name: "Create organization" })
        .locator("button[type=submit]")
        .click()
      await page.getByRole("button", { name: /^Manage Studio/ }).click()
      await expect(page).toHaveURL(/\/organization\/[^/]+\/settings$/)
      const organization = await checkTabs("Organization", "Settings")
      await organization.getByRole("tab", { name: "People" }).press("Space")
      await expect(page).toHaveURL(/\/organization\/[^/]+\/people$/)
      await checkTabs("Organization", "People")
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
