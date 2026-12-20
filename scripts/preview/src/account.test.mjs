import { createRequire } from "node:module"
import { test } from "node:test"

const baseURL = process.env.PREVIEW_URL
const require = createRequire(new URL("../../../apps/playground/package.json", import.meta.url))

for (const topic of ["components", "effectcn"]) {
  test(`${topic} previews show one account control`, { skip: !baseURL }, async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL })
    await page.goto(`/${topic}/`)
    await expect(page.locator("account-example")).toHaveCount(0)
    for (const view of ["sign-in", "sign-up", "session"]) {
      await page.goto(`/${topic}/${view}/`)
      const example = page.locator("account-example")
      await example.scrollIntoViewIfNeeded()
      const installed = await example.locator("iframe").count()
      const demo = installed ? example.frameLocator("iframe") : example.locator(".canvas")
      const button = (name) => demo.getByRole("button", { name, exact: true })
      const fields = demo.locator("form input")
      await expect(demo.locator("form")).toHaveCount(1)
      await expect(fields).toHaveCount(view === "session" ? 0 : view === "sign-up" ? 3 : 2)
      await expect(demo.locator('[aria-pressed], [aria-label="Example state"]')).toHaveCount(0)
      await expect(example.locator(".toolbar")).toHaveCount(0)
      await expect(example.getByRole("button", { name: "Narrow" })).toHaveCount(0)
      await expect(page.locator("body")).not.toContainText("Nothing is sent or saved.")
      await expect(demo.locator("[data-account-view]")).not.toContainText("Use fictional details.")
      const submit = demo.locator('button[type="submit"]')
      await submit.hover()
      await expect(submit).toHaveAttribute("title", "Demo only. Nothing is sent or saved.")
      await expect(demo.locator('input[title], button[type="button"][title]')).toHaveCount(0)
      if (view === "session") {
        await expect(demo.getByText("alex@example.test")).toBeVisible()
        await button("Sign out").click()
      } else if (view === "sign-up") {
        await demo.getByLabel("Display name").fill("Alex Morgan")
        await demo.getByLabel("Email").fill("alex@example.test")
        await demo.getByLabel("Password").fill("fictional example")
        await button("Create account").click()
      } else {
        await button("Create account").click()
        await button("Back to sign in").click()
        await button("Sign in").click()
        await expect(demo.getByRole("status")).toHaveText("Check your email and password.")
        await demo.getByLabel("Email").fill("alex@example.test")
        await demo.getByLabel("Password").fill("fictional example")
        await button("Sign in").click()
        await expect(demo.getByRole("status")).toHaveText("Signing in…")
        await expect(button("Sign in")).toBeDisabled()
        await button("Sign out").click()
      }
      await expect(button("Sign in")).toBeVisible()
      await expect(demo.getByLabel("Password")).toHaveValue("")
    }
  })
}
