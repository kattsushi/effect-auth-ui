import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  for (const es of [false, true]) {
    test(`${name}: ${es ? "es" : "en"} credential fields and auth links`, async ({ page }) => {
      const origin = `https://${host}:${port + 245}`
      const auth = createCombinedHandler({ origin, filename: ":memory:" })
      const server = await serve(port + 245, auth.fetch, name, es ? "es" : "en")
      try {
        await page.setViewportSize({ width: 360, height: 800 })
        await page.goto(origin + "/?register")
        const legacy = page.locator('input[autocomplete="new-password"]')
        await expect(legacy).toHaveAttribute("minlength", "15")
        await legacy.pressSequentially("short")
        expect(await legacy.evaluate((input) => input.validity.tooShort)).toBe(true)
        const login = "/auth/sign-in?continue=account"
        const register = "/auth/sign-up?continue=account"
        await page.goto(origin + login)
        const main = page.getByRole("main")
        const link = main.getByRole("link")
        await expect(link).toHaveAttribute("href", register)
        const prompt = main.getByText(es ? "¿No tienes una cuenta?" : "Don't have an account?")
        await expect(prompt).toHaveCSS("text-align", "center")
        await link.click()
        await expect(page).toHaveURL(origin + register)
        await expect(link).toHaveAttribute("href", login)
        await expect(
          main.getByText(es ? "¿Ya tienes una cuenta?" : "Already have an account?"),
        ).toBeVisible()
        const password = main.getByLabel(es ? "Contraseña" : "Password", { exact: true })
        const show = main.getByRole("button", { name: es ? "Mostrar contraseña" : "Show password" })
        const hide = main.getByRole("button", { name: es ? "Ocultar contraseña" : "Hide password" })
        await password.fill("short")
        await show.press("Enter")
        await expect(password).toHaveAttribute("type", "text")
        await expect(password).toHaveValue("short")
        await expect(hide).toBeFocused()
        await hide.press("Space")
        await expect(password).toHaveAttribute("type", "password")
        await main.getByRole("button", { name: es ? "Crear cuenta" : "Create account" }).click()
        await expect(main.getByLabel(es ? "Nombre para mostrar" : "Display name")).toBeFocused()
        await expect(password).toHaveAccessibleDescription(/15/)
        await expect(
          main.getByText(
            es ? "Introduce un correo electrónico válido." : "Enter a valid email address.",
          ),
        ).toBeVisible()
        await password.fill(crypto.randomUUID())
        await expect(password).toHaveAccessibleDescription("")
        await link.click()
        await expect(page).toHaveURL(origin + login)
        await expect(password).toHaveValue("")
        await main
          .getByLabel(es ? "Correo electrónico" : "Email", { exact: true })
          .fill("member@example.test")
        await password.fill(crypto.randomUUID())
        await show.click()
        await password.press("Enter")
        await expect(main.getByRole("status")).toHaveText(
          es ? "Revisa tu correo electrónico y contraseña." : "Check your email and password.",
        )
        await expect(password).toHaveValue("")
        await expect(password).toHaveAttribute("type", "password")
        await expect(password).toHaveAccessibleDescription("")
      } finally {
        await server.close()
        await auth.close()
      }
    })
  }
}
