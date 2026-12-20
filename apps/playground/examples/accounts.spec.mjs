import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createAuthHandler } from "../src/server/auth.ts"

test("installed account views keep simultaneous sessions independent", async ({ context }) => {
  const directory = await mkdtemp(join(tmpdir(), "account-examples-"))
  const cleanup = []
  const pages = []
  const email = crypto.randomUUID() + "@example.test"
  try {
    for (const [name, { host, port }] of Object.entries(examples)) {
      const origin = `https://${host}:${port + 10}`
      const auth = createAuthHandler({ filename: join(directory, name + ".sqlite"), origin })
      cleanup.push(() => auth.close())
      const server = await serve(port + 10, auth.fetch, name)
      cleanup.push(() => server.close())
      const page = await context.newPage()
      pages.push(page)
      await page.setViewportSize({ width: 375, height: 812 })
      await page.goto(origin + "/auth/sign-in")
      await expect(page).toHaveTitle("Account")
      const password = crypto.randomUUID()
      const submit = async (candidate = password) => {
        await page.getByLabel("Email").fill(email)
        await page.getByLabel("Password", { exact: true }).fill(candidate)
        await page.getByLabel("Password", { exact: true }).press("Enter")
      }
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
      await expect(page.locator("#app")).not.toContainText("Effect Auth UI")
      await expect(page.locator("body")).not.toContainText(/UiContext|effectcn/i)
      await expect(page.getByText("Use test details only", { exact: true })).toHaveCount(0)
      const input = page.getByLabel("Password", { exact: true })
      expect(await input.getAttribute("name")).toBeNull()
      await expect(input).toHaveClass(name === "example-effectcn" ? /border-input/ : /\bx\w+/)
      await page.getByRole("link", { name: "Create account" }).click()
      await page.getByLabel("Display name").fill(name)
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await expect(input).toHaveValue("")
      const requireSession = () =>
        page.evaluate(async () => (await fetch("/auth/requireSession")).status)
      expect(await requireSession()).toBe(400)
      const rejected = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/auth/passwordSignIn" &&
          response.request().method() === "POST",
      )
      await submit(crypto.randomUUID())
      expect((await rejected).status()).toBe(400)
      await expect(page.getByRole("status")).toHaveText("Check your email and password.")
      await expect(input).toHaveValue("")
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
      expect(await requireSession()).toBe(400)

      await submit()
      await expect(page).toHaveURL(origin + "/settings/account")
      await page.goto(origin)
      await expect(
        page.locator(".account-home").getByRole("button", { name: "Account menu" }),
      ).toBeVisible()
      await expect(
        page
          .locator(".account-home")
          .getByRole("button", { name: "Account menu" })
          .getByText(name, { exact: true }),
      ).toBeVisible()
      expect(await requireSession()).toBe(200)
    }
    for (const page of pages) {
      await page.reload()
      await expect(
        page.locator(".account-home").getByRole("button", { name: "Account menu" }),
      ).toBeVisible()
      await page.locator(".account-home").getByRole("button", { name: "Account menu" }).click()
      await page.getByRole("menuitem", { name: "Sign out" }).click()
      await expect(page).toHaveURL(/\/auth\/sign-in$/)
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible()
      expect(await page.evaluate(async () => (await fetch("/auth/requireSession")).status)).toBe(
        400,
      )
    }
  } finally {
    for (const close of cleanup.reverse()) await close()
    await rm(directory, { recursive: true, force: true })
  }
})
