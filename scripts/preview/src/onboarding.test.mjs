// Run against the built site, including its Pagefind index.
import { createRequire } from "node:module"
import { test } from "node:test"

const baseURL = process.env.PREVIEW_URL
const require = createRequire(new URL("../../../apps/playground/package.json", import.meta.url))
const providers = { components: "UiContext", effectcn: "effectcn" }

async function open(t) {
  const { chromium, expect } = require("@playwright/test")
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ baseURL, viewport: { width: 320, height: 800 } })
  return { page, expect }
}

test(
  "installation guides no longer require unpublished local packages",
  { skip: !baseURL },
  async (t) => {
    const { page, expect } = await open(t)
    for (const prefix of Object.keys(providers)) {
      for (const guide of ["account-installation", "authentication", "organizations-panel"]) {
        const response = await page.goto(`/${prefix}/${guide}/`)
        expect(response.status()).toBe(200)
        expect(await page.locator("main").innerText()).not.toMatch(
          /unpublished|preview packages available locally|require a local workspace/,
        )
      }
    }
    await page.goto("/reference/")
    await expect(page.locator("main")).toContainText("npm packages")
  },
)

test("all header links fit before scrolling on narrow screens", { skip: !baseURL }, async (t) => {
  const { page, expect } = await open(t)
  for (const path of ["/", "/roadmap/"]) {
    await page.goto(path)
    await page.evaluate(() => document.fonts.ready)
    const links = page.locator("header nav a")
    await expect(links).toHaveCount(4)
    for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 })
  }
})

test(
  "search distinguishes providers without changing guide headings",
  { skip: !baseURL },
  async (t) => {
    const { page, expect } = await open(t)
    await page.goto("/components/authentication/")
    await expect(page.locator("h1#_top")).toHaveText("Authentication")
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await page.getByRole("textbox", { name: "Search" }).fill("Yielded Auth")
    for (const [prefix, provider] of Object.entries(providers)) {
      const result = page.locator(`dialog a[href*="/${prefix}/authentication/"]`).first()
      await expect(result).toHaveText(`${provider} · Authentication`)
    }
  },
)
