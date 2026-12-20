import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import { createAuthHandler } from "../src/server/auth.ts"
import { serve } from "../src/preview.ts"

test("registration, restart, protected dashboard and sign-out", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "playground-e2e-"))
  const port = 4174
  const origin = `https://127.0.0.1:${port}`
  const open = () => createAuthHandler({ filename: join(directory, "test.sqlite"), origin })
  let auth = open()
  const server = await serve(port, (request) => auth.fetch(request))
  try {
    const email = crypto.randomUUID() + "@example.test"
    const password = crypto.randomUUID()
    const heading = (name) => page.getByRole("heading", { name, exact: true })
    const submit = async () => {
      await page.getByLabel("Email").fill(email)
      await page.getByLabel("Password").fill(password)
      await page.getByLabel("Password").press("Enter")
    }
    const protectedRead = () => page.request.get(origin + "/auth/requireSession")
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(origin)
    await expect(heading("Sign in")).toBeVisible()
    expect((await protectedRead()).status()).toBe(400)
    await page.getByRole("button", { name: "Create account" }).click()
    await page.getByLabel("Display name").fill("Test member")
    await submit()
    await expect(page.getByRole("status")).toContainText("Registration received")
    expect((await protectedRead()).status()).toBe(400)
    await auth.close()
    auth = open()
    await submit()
    await expect(heading("Dashboard")).toBeVisible()
    expect((await protectedRead()).status()).toBe(200)
    expect(
      (
        await page.request.post(origin + "/auth/signOut", {
          headers: { origin: "https://foreign.invalid", "x-effect-auth-csrf": "1" },
        })
      ).status(),
    ).toBe(403)
    await page.reload()
    await expect(page.getByText("Test member")).toBeVisible()
    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page.getByRole("status")).toHaveText("Signed out.")
    await page.reload()
    await expect(heading("Sign in")).toBeVisible()
    expect((await protectedRead()).status()).toBe(400)
  } finally {
    await server.close()
    await auth.close()
    await rm(directory, { recursive: true, force: true })
  }
})
