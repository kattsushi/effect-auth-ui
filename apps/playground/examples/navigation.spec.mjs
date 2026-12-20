import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  const origin = `https://${host}:${port + 110}`
  test.describe(name, () => {
    let auth, server
    test.beforeEach(async () => {
      auth = createCombinedHandler({ origin, filename: ":memory:" })
      server = await serve(port + 110, auth.fetch, name)
    })
    test.afterEach(async () => {
      await server?.close()
      await auth.close()
    })

    test("guests see only account actions", async ({ page }) => {
      await page.goto(origin + "/auth/sign-in")
      await expect(page.getByLabel("Password", { exact: true })).toBeVisible()
      await expect(page.getByRole("link", { name: /Organizations|Administration/ })).toHaveCount(0)
    })

    for (const target of ["organizations", "admin"]) {
      test(`requires sign-in before ${target} and returns after login`, async ({ page }) => {
        const privateRequests = []
        page.on("request", (r) => {
          if (/\/auth\/(admin|organizations)\//.test(r.url())) privateRequests.push(r.url())
        })
        await page.goto(`${origin}/?${target}`)
        await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
        await expect(page).toHaveURL(`${origin}/?continue=${target}`)
        const password = crypto.randomUUID()
        const submit = async () => {
          await page.getByLabel("Email").fill("demo@example.test")
          await page.getByLabel("Password", { exact: true }).fill(password)
          await page.getByLabel("Password", { exact: true }).press("Enter")
        }
        await page.getByRole("button", { name: "Create account" }).click()
        await page.getByLabel("Display name").fill("Demo")
        await submit()
        await expect(page.getByRole("status")).toContainText("Registration received")
        expect(privateRequests).toEqual([])
        await submit()
        await expect(page).toHaveURL(`${origin}/?${target}`)
        if (target === "organizations") {
          await page.getByRole("button", { name: "Create organization", exact: true }).click()
          const field = page.getByLabel("Organization name")
          await expect(field).toBeVisible()
          if (name === "example-effectcn") await expectControlStyle(field)
          await page.keyboard.press("Escape")
        } else {
          await expect(page.getByRole("status")).toContainText("Administrator access required")
          await expect(page.getByLabel("Search users")).toHaveCount(0)
        }
        await page.getByRole("link", { name: "Effect Auth UI" }).click()
        await page.locator(".account-home").getByRole("button", { name: "Account menu" }).click()
        await page.getByRole("menuitem", { name: "Sign out" }).click()
        await expect(page).toHaveURL(/\/auth\/sign-in$/)
        await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
        await expect(page.getByRole("link", { name: /Organizations|Administration/ })).toHaveCount(
          0,
        )
      })
    }
    if (name === "example-effectcn")
      test("emits the installed input utilities", async ({ page }) => {
        await page.goto(origin + "/auth/sign-in")
        await expectControlStyle(page.getByLabel("Password", { exact: true }))
        await page.getByRole("link", { name: "Create account" }).click()
        await expectControlStyle(page.getByLabel("Display name"))
      })
  })
}

async function expectControlStyle(input) {
  await expect(input).toHaveClass(/border-input/)
  await expect(input).toHaveCSS("border-top-width", "1px")
  await expect(input).not.toHaveCSS("padding-left", "0px")
  await expect(input).not.toHaveCSS("border-top-left-radius", "0px")
}
