import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: account menu layout follows guests into settings`, async ({ page }) => {
    const origin = `https://${host}:${port + 265}`
    const auth = createCombinedHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 265, auth.fetch, name, "auto")
    try {
      await page.setViewportSize({ width: 1600, height: 960 })
      await page.setExtraHTTPHeaders({ "Accept-Language": "en" })
      await page.goto(origin)
      const html = page.locator("html")
      const home = page.locator(".account-home")
      await home.getByRole("button", { name: "Account menu" }).click()
      await expect(html).toHaveAttribute("data-layout", "centered")
      await expect(home).toHaveCSS("width", "1152px")
      const layout = page.getByRole("tablist", { name: "Layout" })
      const centered = layout.getByRole("tab", { name: "Centered" })
      await expect(centered).toHaveAttribute("aria-selected", "true")
      await page.getByRole("menuitem", { name: "Sign Up" }).press("ArrowDown")
      await expect(centered).toBeFocused()
      await page.keyboard.press("ArrowDown")
      await expect(page.getByRole("tab", { name: "System" })).toBeFocused()
      await page.keyboard.press("ArrowUp")
      await expect(centered).toBeFocused()
      await layout.getByRole("tab", { name: "Full" }).click()
      await expect(html).toHaveAttribute("data-layout", "full")
      await expect(home).toHaveCSS("width", "1600px")
      await page.keyboard.press("Escape")
      const banner = page.getByRole("banner")
      await banner.getByRole("button", { name: "Account menu" }).click()
      await expect(layout.getByRole("tab", { name: "Full" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await page.getByRole("menuitem", { name: "Sign Up" }).click()
      await expect(page).toHaveURL(origin + "/auth/sign-up")
      await expect(html).toHaveAttribute("data-layout", "full")
      await page.getByLabel("Display name").fill("Alex Demo")
      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill("layout@example.test")
        const input = page.getByLabel("Password", { exact: true })
        await input.fill(password)
        await input.press("Enter")
      }
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      await expect(page.locator(".settings-page")).toHaveCSS("width", "1600px")
      await page.route("**/settings/organizations", (route) =>
        route.continue({ headers: { ...route.request().headers(), "accept-language": "es-AR" } }),
      )
      await page.goto(origin + "/settings/organizations")
      const directory = page.locator(".org-page")
      await expect(directory).toHaveCSS("width", "1552px")
      const trigger = banner.getByRole("button", { name: "Menú de cuenta" })
      await trigger.click()
      const spanish = page.getByRole("tablist", { name: "Diseño" })
      await expect(spanish.getByRole("tab", { name: "Completo" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await spanish.getByRole("tab", { name: "Centrado" }).press("Enter")
      await expect(html).toHaveAttribute("data-layout", "centered")
      await expect(directory).toHaveCSS("width", "1104px")
      await page.keyboard.press("Escape")
      await expect(trigger).toBeFocused()
      await page.reload()
      await expect(html).toHaveAttribute("data-layout", "centered")
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(directory).toHaveCSS("width", "358px")
      await expect(directory.getByRole("button", { name: "Crear organización" })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
