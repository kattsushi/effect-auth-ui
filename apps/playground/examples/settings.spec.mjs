import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: guest home opens sign-in from the full user button`, async ({ page }) => {
    const origin = `https://${host}:${port + 150}`
    const auth = createCombinedHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 150, auth.fetch, name, "en")
    try {
      await page.goto(origin)
      const home = page.locator(".account-home").getByRole("button", { name: "Account menu" })
      await expect(home).toBeVisible()
      await expect(page.getByLabel("Password", { exact: true })).not.toBeVisible()
      await home.click()
      await page.getByRole("menuitem", { name: "Sign in" }).click()
      await expect(page).toHaveURL(origin + "/auth/sign-in")
      await expect(page.getByLabel("Email", { exact: true })).toBeVisible()
    } finally {
      await server.close()
      await auth.close()
    }
  })

  test(`${name}: direct sign-up, user button and account settings`, async ({ page }) => {
    const origin = `https://${host}:${port + 150}`
    const auth = createCombinedHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 150, auth.fetch, name, "en")
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      const bar = page.getByRole("banner")
      await page.goto(origin + "/settings/account")
      await expect(page).toHaveURL(origin + "/auth/sign-in?continue=account")
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
      await expect(page.locator(".settings-page")).toHaveCount(0)
      const workspace = bar.getByRole("button", { name: "Organization", exact: true })
      await expect(workspace).toBeDisabled()
      await expect(page.getByLabel("Email", { exact: true })).toHaveAttribute(
        "placeholder",
        "m@example.com",
      )
      await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
        "placeholder",
        "Password",
      )
      const guest = bar.getByRole("button", { name: "Account menu", exact: true })
      await guest.click()
      await expect(page.getByRole("menuitem")).toHaveCount(2)
      await expect(page.getByRole("tablist", { name: "Theme" }).getByRole("tab")).toHaveCount(3)
      await expect(page.getByRole("menuitem", { name: "Sign out" })).toHaveCount(0)
      await page.keyboard.press("Escape")
      await expect(guest).toBeFocused()
      const response = await page.goto(origin + "/auth/sign-up")
      expect(response.status()).toBe(200)
      await expect(page.getByLabel("Display name")).toBeVisible()
      await expect(page.getByRole("banner")).toHaveCSS("position", "sticky")
      await expect(
        page.getByRole("banner").getByRole("link", { name: /Effect Auth UI/i }),
      ).toBeVisible()
      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill("alex@example.test")
        await page.getByLabel("Password", { exact: true }).fill(password)
        await page.getByLabel("Password", { exact: true }).press("Enter")
      }
      await page.getByLabel("Display name").fill("Alex Demo")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      await expect(page).toHaveURL(origin + "/settings/account")
      await expect(page.locator(".settings-page")).toContainText("Alex Demo")
      await page.goto(origin)
      const full = page.locator(".account-home button").first()
      await expect(full).toContainText("Alex Demo")
      await expect(full).toContainText("alex@example.test")
      await full.click()
      await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(full).toBeFocused()
      await expect(
        page.getByRole("banner").getByRole("button", { name: /Alex Demo/i }),
      ).toBeVisible()
      await page
        .getByRole("banner")
        .getByRole("button", { name: /account menu/i })
        .click()
      await page.keyboard.press("Escape")
      await expect(page.getByRole("menuitem", { name: /Settings/ })).toHaveCount(0)
      await bar.getByRole("button", { name: /account menu/i }).press("Enter")
      await page.getByRole("menuitem", { name: /Settings/i }).click()
      await expect(page).toHaveURL(origin + "/settings/account")
      await page.route("**/auth/signOut", (route) => route.abort(), { times: 1 })
      await bar.getByRole("button", { name: "Account menu" }).click()
      await page.getByRole("menuitem", { name: "Sign out" }).click()
      await expect(bar).toContainText("still signed in")
      await expect(page.locator(".settings-page")).toBeVisible()
      await expect(bar.getByRole("button", { name: /Alex Demo/ })).toBeVisible()
      await expect(page.locator("#app")).toContainText("alex@example.test")
      await page.getByRole("tab", { name: "Security", exact: true }).click()
      await expect(page).toHaveURL(origin + "/settings/security")
      await page.reload()
      await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible()
      await bar.getByRole("button", { name: /Alex Demo/ }).waitFor()
      let lists = 0
      page.on("request", (request) => {
        if (request.url() === origin + "/auth/organizations/list") lists++
      })
      await page.getByRole("tab", { name: "Organizations", exact: true }).click()
      await expect(page).toHaveURL(origin + "/settings/organizations")
      const create = page.locator(".org-create button[aria-expanded]")
      await expect(create).toBeEnabled()
      await expect(create).toHaveAttribute("aria-expanded", "false")
      await expect(page.getByLabel("Organization name")).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      const selector = bar.getByRole("button", { name: /Alex Demo/ })
      await expect(selector).toBeVisible()
      expect(lists).toBe(1)
      await selector.click()
      await page.getByRole("menuitem", { name: /Create organization/ }).click()
      await expect(page.getByLabel("Organization name")).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(create).toBeFocused()
      await selector.click()
      await page.getByRole("menuitem", { name: /Create organization/ }).click()
      await expect(page.getByLabel("Organization name")).toBeFocused()
      await page.getByLabel("Organization name").fill("Studio")
      await page.getByLabel("URL slug (optional)").fill("")
      await page
        .getByRole("form", { name: "Create organization" })
        .getByRole("button", { name: "Create organization", exact: true })
        .click()
      await expect(page.getByRole("button", { name: /^Select Studio/ })).toBeEnabled()
      await selector.click()
      await page.getByRole("menuitem", { name: /Studio/ }).click()
      await expect(page).toHaveURL(/\/organization\/[a-zA-Z0-9_-]+\/settings$/)
      const studio = bar.getByRole("button", { name: /Studio/ })
      await expect(studio).toBeVisible()
      await page.reload()
      await expect(studio).toBeVisible()
      await page.route("**/auth/organizations/select", (route) => route.abort(), { times: 1 })
      await studio.click()
      await page.getByRole("menuitem", { name: /Alex Demo/ }).click()
      await expect(bar).toContainText("Unable to confirm")
      await expect(page.locator("#app")).toHaveAttribute("inert", "")
      await page.reload()
      await expect(studio).toBeVisible()
      await bar.getByRole("button", { name: /account menu/i }).click()
      await page.getByRole("menuitem", { name: /Sign out/ }).click()
      await expect(page).toHaveURL(origin + "/auth/sign-in")
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
      await expect(studio).toHaveCount(0)
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
