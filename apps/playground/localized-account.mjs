import { openOrganizations, pickUserAction } from "./examples/user-menu.mjs"
import { expect, test } from "@playwright/test"
import { serve } from "./src/preview.ts"
import { createCombinedHandler } from "./src/server/combined.ts"

export function localizedAccount(host, port, name) {
  test(`${name ?? "playground"}: the application selects the language before mounting`, async ({
    browser,
  }) => {
    const origin = `https://${host}:${port}`
    const fallback = `https://${host}:${port + 10}`
    const auth = createCombinedHandler({
      organizationOptions: { allowSlug: true },
      origin,
      filename: ":memory:",
      roleEditor: { actions: ["reports.read"] },
    })
    const other = createCombinedHandler({ origin: fallback, filename: ":memory:" })
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      locale: "es-AR",
      viewport: { width: 360, height: 800 },
    })
    let server, defaultServer
    try {
      server = await serve(port, auth.fetch, name, "es-AR")
      defaultServer = await serve(port + 10, other.fetch, name)
      const english = await context.newPage()
      const spanish = await context.newPage()
      const path = name ? "/auth/sign-in" : "/"
      const [en, es] = await Promise.all([
        english.goto(fallback + path),
        spanish.goto(origin + path),
      ])
      expect(await en.text()).toContain('<html lang="en">')
      const initial = await es.text()
      expect(initial).toContain('<html lang="es-AR">')
      expect(initial).toContain("<title>Cuenta</title>")
      expect(initial).toContain(name ? "Comprobando la sesión…" : "Cargando la cuenta…")
      await expect(english.getByRole("heading", { name: "Sign in" })).toBeVisible()
      await expect(spanish.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible()
      if (name)
        await expect(spanish.getByText("Usa solo datos de prueba", { exact: true })).toHaveCount(0)
      await spanish.getByRole(name ? "link" : "button", { name: "Crear cuenta" }).click()
      const password = crypto.randomUUID()
      const submit = async (value) => {
        await spanish.getByLabel("Correo electrónico", { exact: true }).fill("local@example.test")
        await spanish.getByLabel("Contraseña", { exact: true }).fill(value)
        await spanish.getByLabel("Contraseña", { exact: true }).press("Enter")
      }
      await spanish.getByLabel("Nombre para mostrar").fill("Taylor")
      await submit(password)
      await expect(spanish.getByRole("status")).toContainText("Registro recibido")
      await submit(crypto.randomUUID())
      await expect(spanish.getByRole("status")).toContainText(
        "Revisa tu correo electrónico y contraseña",
      )
      await submit(password)
      if (name) await expect(spanish.locator(".settings-page .appearance")).toBeVisible()
      else await expect(spanish.getByRole("heading", { name: "Panel de control" })).toBeVisible()
      if (name) await pickUserAction(spanish, /Administración/)
      else await spanish.getByRole("link", { name: "Administración", exact: true }).click()
      await expect(spanish.getByText("Se requieren permisos de administrador.")).toBeVisible()
      if (name) await openOrganizations(spanish, true)
      else await spanish.getByRole("link", { name: "Organizaciones", exact: true }).click()
      if (name) await spanish.locator('.org-create [aria-expanded="false"]').click()
      await spanish.getByLabel("Nombre de la organización").fill("Studio")
      await spanish
        .locator("form")
        .getByRole("button", { name: "Crear organización", exact: true })
        .click()
      await expect(spanish.getByRole("button", { name: /^Seleccionar Studio/ })).toBeEnabled()
      await spanish.getByRole("button", { name: /^Administrar Studio/ }).click()
      if (name) await spanish.getByRole("tab", { name: "Roles", exact: true }).click()
      await expect(spanish.getByRole("heading", { name: "Roles y permisos" })).toBeVisible()
      await expect(spanish.getByLabel("ID del rol", { exact: true })).toHaveCount(0)
      await spanish.getByRole("button", { name: "Nuevo rol", exact: true }).click()
      await spanish.getByLabel("ID del rol", { exact: true }).fill("analyst")
      await spanish.getByLabel("reports.read", { exact: true }).check()
      await spanish.getByRole("button", { name: "Revisar cambios" }).click()
      await expect(spanish.getByText("Roles afectados: analyst")).toBeVisible()
      await spanish.getByRole("button", { name: "Confirmar cambios" }).click()
      await expect(spanish.getByRole("button", { name: "analyst", exact: true })).toBeEnabled()
      const roleSearch = spanish.getByLabel("Buscar por ID del rol", { exact: true })
      await roleSearch.fill("missing-role")
      await expect(spanish.getByText("Ningún rol coincide con los filtros.")).toBeVisible()
      await roleSearch.fill("anal")
      const resource = spanish.getByRole("combobox", { name: "Recurso efectivo", exact: true })
      if (name === "example-effectcn") {
        await resource.click()
        await spanish.getByRole("option", { name: "reports", exact: true }).click()
      } else await resource.selectOption("reports")
      const analyst = spanish.getByRole("button", { name: "analyst", exact: true })
      await expect(analyst).toBeVisible()
      await analyst.click()
      await expect(roleSearch).toHaveCount(0)
      await spanish.getByRole("button", { name: "Volver a roles", exact: true }).click()
      await expect(roleSearch).toHaveValue("anal")
      if (name === "example-effectcn") await expect(resource).toHaveText("reports")
      else await expect(resource).toHaveValue("reports")
      await expect(analyst).toBeFocused()
      if (name) await spanish.getByRole("link", { name: "Effect Auth UI" }).click()
      else await spanish.getByRole("link", { name: "Volver a la cuenta", exact: true }).click()
      if (name) {
        await pickUserAction(spanish, "Cerrar sesión")
        await expect(spanish.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible()
      } else {
        await spanish.getByRole("button", { name: "Cerrar sesión" }).click()
        await expect(spanish.getByRole("status")).toContainText("Sesión cerrada.")
      }
      await expect(english.getByRole("heading", { name: "Sign in" })).toBeVisible()
      await spanish.goto(fallback + path)
      await expect(spanish.getByRole("heading", { name: "Sign in" })).toBeVisible()
    } finally {
      await context.close()
      await Promise.all([server?.close(), defaultServer?.close()])
      await Promise.all([auth.close(), other.close()])
    }
  })

  for (const mode of ["auto", "browser", "en-GB"]) {
    test(`${name ?? "playground"}: ${mode} respects the chosen locale source`, async ({
      browser,
    }) => {
      const address = port + 20 + ["auto", "browser", "en-GB"].indexOf(mode) * 10
      const origin = `https://${host}:${address}`
      const auth = createCombinedHandler({ origin, filename: ":memory:" })
      const server = await serve(address, auth.fetch, name, mode)
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        locale: mode === "auto" ? "es-MX" : "es-AR",
      })
      try {
        const page = await context.newPage()
        if (mode === "auto") {
          const check = async (preferences, expected) => {
            const response = await context.request.get(origin + "/?organizations", {
              headers: { "Accept-Language": preferences },
            })
            expect(response.status()).toBe(200)
            expect(response.headers()["vary"]).toContain("Accept-Language")
            expect(await response.text()).toContain(`<html lang="${expected}">`)
          }
          const missing = await context.request.get(origin, { headers: { "Accept-Language": "" } })
          expect(await missing.text()).toContain("data-browser-locale")
          await Promise.all([
            check("fr, en;q=0.3, es-MX;q=0.9", "es-MX"),
            check("es;q=0, en-CA", "en-CA"),
            check("es;q=invalid, de", "en"),
            check("es-CL, en", "es-CL"),
            check("*;q=0.8, en;q=0", "es"),
          ])
          // Keep Chromium's real request locale but give the client a conflicting preference.
          await page.addInitScript(() => {
            Object.defineProperty(navigator, "languages", { get: () => ["en-US"] })
          })
        }
        const response = await page.goto(origin + (name ? "/auth/sign-in" : "/"))
        const expected = { auto: "es-MX", browser: "es-AR", "en-GB": "en-GB" }[mode]
        if (mode === "auto") expect(await response.text()).toContain("<title>Cuenta</title>")
        await expect(
          page.getByRole("heading", { name: mode === "en-GB" ? "Sign in" : "Iniciar sesión" }),
        ).toBeVisible()
        await expect(page.locator("html")).toHaveAttribute("lang", expected)
        await expect(page).toHaveTitle(mode === "en-GB" ? "Account" : "Cuenta")
      } finally {
        await context.close()
        await server.close()
        await auth.close()
      }
    })
  }
}
