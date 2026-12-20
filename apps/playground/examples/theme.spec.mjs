import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"
import { pickUserAction } from "./user-menu.mjs"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: guest and signed-in theme preferences`, async ({ page }) => {
    const origin = `https://${host}:${port + 225}`
    const auth = createCombinedHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 225, auth.fetch, name, "auto")
    try {
      const root = page.locator("html")
      await page.setViewportSize({ width: 390, height: 844 })
      await page.setExtraHTTPHeaders({ "Accept-Language": "en" })
      await page.emulateMedia({ colorScheme: "light" })
      await page.goto(origin + "/auth/sign-up")
      const trigger = page.getByRole("banner").getByRole("button", { name: "Account menu" })
      await trigger.click()
      const tabs = page.getByRole("tablist", { name: "Theme", exact: true })
      await expect(tabs.getByRole("tab")).toHaveCount(3)
      await expect(tabs.getByRole("tab", { name: "System" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await expect(page.getByRole("menuitem", { name: /Theme:/ })).toHaveCount(0)
      await tabs.getByRole("tab", { name: "Dark" }).click()
      await expect(tabs.getByRole("tab", { name: "Dark" })).toHaveAttribute("aria-selected", "true")
      await expect(page.getByRole("menu")).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(trigger).toBeFocused()
      await expect(root).toHaveCSS("color-scheme", "dark")
      await page.reload()
      await expect(root).toHaveCSS("color-scheme", "dark")
      await expect(page.getByRole("banner")).toHaveCSS("color-scheme", "dark")
      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill("theme@example.test")
        const input = page.getByLabel("Password", { exact: true })
        await input.fill(password)
        await input.press("Enter")
      }
      await page.getByLabel("Display name").fill("Alex Demo")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      await expect(
        page.getByRole("banner").getByRole("button", { name: /Alex Demo/ }),
      ).toBeVisible()
      await page.route("**/settings/account", (route) =>
        route.continue({ headers: { ...route.request().headers(), "accept-language": "es-AR" } }),
      )
      await pickUserAction(page, /Settings/)
      await expect(page).toHaveURL(origin + "/settings/account")
      await expect(page.locator(".settings-page")).toHaveCSS("color-scheme", "dark")
      await page.emulateMedia({ colorScheme: "dark" })
      await expect(page.getByRole("heading", { name: "Apariencia" })).toBeVisible()
      const account = await page.locator("#app main").boundingBox()
      const appearance = await page.locator(".appearance").boundingBox()
      expect(appearance.y - account.y - account.height).toBeGreaterThanOrEqual(16)
      expect(appearance.width).toBeCloseTo(account.width, 0)
      await expect(page.locator(".appearance > h2 + div")).toContainText("Tema")
      const radios = name === "example-effectcn"
      const choices = page
        .locator(".appearance")
        .getByRole(radios ? "radiogroup" : "group", { name: "Tema" })
      const selected = radios
        ? choices.getByRole("radio", { checked: true })
        : choices.getByRole("button", { pressed: true })
      await expect(selected).toHaveCount(1)
      await expect(selected).toHaveAccessibleName("Oscuro")
      for (const label of ["Sistema", "Claro", "Oscuro"]) {
        const control = choices.getByRole(radios ? "radio" : "button", { name: label, exact: true })
        await expect(control).toBeVisible()
        const tile = radios ? choices.locator("label").filter({ hasText: label }) : control
        const preview = tile.locator('svg[aria-hidden="true"]').last()
        await expect(preview).toBeVisible()
        const box = await preview.boundingBox()
        expect(box.width).toBeGreaterThan(64)
        expect(box.height).toBeGreaterThan(32)
        expect(box.x).toBeGreaterThanOrEqual(appearance.x)
        expect(box.x + box.width).toBeLessThanOrEqual(appearance.x + appearance.width)
      }
      if (radios) {
        const box = await selected.boundingBox()
        expect(box.height).toBeCloseTo(box.width, 0)
        await selected.press("ArrowLeft")
        await expect(choices.getByRole("radio", { name: "Claro" })).toBeFocused()
        await expect(selected.locator("span[data-checked]")).toBeVisible()
      } else {
        await choices.getByRole("button", { name: "Claro" }).press("Space")
        await expect(selected.getByText("✓")).toBeVisible()
      }
      await expect(selected).toHaveAccessibleName("Claro")
      await expect(root).toHaveCSS("color-scheme", "light")
      await page.getByRole("banner").getByRole("button", { name: "Menú de cuenta" }).click()
      const spanish = page.getByRole("tablist", { name: "Tema" })
      await expect(spanish.getByRole("tab", { name: "Claro" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await spanish.getByRole("tab", { name: "Claro" }).focus()
      await page.keyboard.press("ArrowLeft")
      await expect(spanish.getByRole("tab", { name: "Sistema" })).toBeFocused()
      await expect(spanish.getByRole("tab", { name: "Sistema" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await page.keyboard.press("ArrowDown")
      await expect(page.getByRole("menuitem", { name: "Cerrar sesión" })).toBeFocused()
      await page.keyboard.press("ArrowUp")
      await expect(spanish.getByRole("tab", { name: "Sistema" })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(selected).toHaveAccessibleName("Sistema")
      await expect(root).toHaveCSS("color-scheme", "dark")
      await page.reload()
      await expect(page.locator(".settings-page")).toHaveCSS("color-scheme", "dark")
      await page.emulateMedia({ colorScheme: "light" })
      await expect(root).toHaveCSS("color-scheme", "light")
      await page.emulateMedia({ colorScheme: "dark" })
      await expect(root).toHaveCSS("color-scheme", "dark")
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
