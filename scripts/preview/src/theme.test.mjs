// Serve the installed preview build, then run with PREVIEW_URL=http://localhost:4321 node --test scripts/preview/src/theme.test.mjs
import { createRequire } from "node:module"
import { test } from "node:test"

const baseURL = process.env.PREVIEW_URL
const require = createRequire(new URL("../../../apps/playground/package.json", import.meta.url))

test(
  "installed controls follow Starlight, including after frame navigation",
  { skip: !baseURL },
  async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL, colorScheme: "light" })
    const theme = page.locator("astro-theme-toggle:visible").first()
    const frame = page.frameLocator('iframe[src^="/installed/"]')
    const fits = async () => {
      await expect
        .poll(() =>
          frame.locator("html").evaluate((root) => ({
            vertical: root.scrollHeight - root.clientHeight,
            horizontal: root.scrollWidth - root.clientWidth,
            extra: Math.max(
              0,
              root.clientHeight -
                Math.max(
                  parseFloat(getComputedStyle(window.frameElement).minHeight) || 0,
                  Math.ceil(document.body.getBoundingClientRect().height),
                ),
            ),
          })),
        )
        .toEqual({ vertical: 0, horizontal: 0, extra: 0 })
    }
    const check = async (mode) => {
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode)
      await expect(frame.locator("html")).toHaveCSS("color-scheme", mode)
      await expect(frame.locator("#app > *").first()).toBeVisible()
      await expect(frame.locator("html.dark")).toHaveCount(mode === "dark" ? 1 : 0)
    }
    for (const library of ["components", "effectcn"]) {
      for (const view of [
        "admin-user-list",
        "organization-create",
        "user-button",
        "user-avatar",
        "organization-switcher",
        "organization-tabs",
        "settings",
        "theme-switcher",
        "theme",
        "sign-in",
        "sign-up",
        "session",
      ]) {
        await page.goto(`/${library}/${view}/`)
        await theme.click()
        await check("dark")
        await fits()
        if (view === "admin-user-list") {
          await frame.getByRole("searchbox").fill("sam")
          await frame.getByRole("button", { name: "Search", exact: true }).click()
          await expect(frame.getByText("Sam Lee", { exact: true })).toBeVisible()
          await expect(frame.getByText("Alex Morgan", { exact: true })).toHaveCount(0)
        }
        if (view === "organization-create") {
          await frame.getByLabel("Organization name").fill("Design team")
          await frame.getByRole("button", { name: "Create organization" }).click()
          await expect(frame.locator("output")).toContainText("Design team")
        }
        if (view === "organization-tabs") {
          await frame.getByRole("tab", { name: "People" }).click()
          await expect(frame.locator("#section-preview")).toContainText("Alex Morgan")
        }
        if (view === "theme-switcher") {
          const tabs = frame.getByRole("tablist", { name: "Theme" })
          const tab = (name) => tabs.getByRole("tab", { name, exact: true })
          const saved = await page.evaluate(() => localStorage.getItem("theme"))
          await expect(tab("Dark")).toHaveAttribute("aria-selected", "true")
          for (const name of ["Light", "Dark", "System", "Dark"]) {
            await tab(name).click()
            await expect(tab(name)).toHaveAttribute("aria-selected", "true")
            const mode = name === "Dark" ? "dark" : "light"
            await expect(frame.locator("html")).toHaveCSS("color-scheme", mode)
            await expect(frame.locator("html.dark")).toHaveCount(mode === "dark" ? 1 : 0)
            await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
            expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe(saved)
          }
        }
        if (view === "theme") {
          await frame
            .getByRole(library === "effectcn" ? "radio" : "button", { name: "Light", exact: true })
            .click()
          await expect(frame.locator("html")).toHaveCSS("color-scheme", "light")
          await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
          await frame
            .getByRole(library === "effectcn" ? "radio" : "button", { name: "Dark", exact: true })
            .click()
          await check("dark")
        }
        if (view === "settings") {
          await frame.getByRole("tab", { name: "Security" }).click()
          await expect
            .poll(() => frame.locator("html").evaluate(() => location.search))
            .toContain("section=security")
          await check("dark")
        }
        await fits()
        await page.setViewportSize({ width: 375, height: 740 })
        await fits()
        if (view === "user-button" || view === "organization-switcher") {
          await frame
            .getByRole("button", { name: view === "user-button" ? "Account" : "Alex Morgan" })
            .click()
          const menu = frame.getByRole("menu")
          await expect(menu).toBeVisible()
          await expect
            .poll(() =>
              menu.evaluate((el) => {
                const rect = el.getBoundingClientRect()
                return (
                  rect.top >= 0 && rect.bottom <= innerHeight && el.scrollHeight <= el.clientHeight
                )
              }),
            )
            .toBe(true)
          await page.keyboard.press("Escape")
        }
        await page.setViewportSize({ width: 1280, height: 720 })
        await theme.click()
        await check("light")
        await fits()
      }
    }
  },
)

test("the landing page separates MVP guides from the roadmap", { skip: !baseURL }, async (t) => {
  const { chromium, expect } = require("@playwright/test")
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ baseURL })
  await page.goto("/")
  const features = page.locator("#features")
  await expect(features).toHaveCount(1)
  await expect(features).not.toContainText("Passkeys")
  await expect(page.locator("#roadmap")).toHaveCount(0)
  await expect(page.locator("#components article")).toHaveCount(3)
  await expect(page.locator("identity-home .foundations")).toBeVisible()
  await expect(page.locator("identity-home details summary")).toBeVisible()
  await expect(page.getByRole("link", { name: "Components", exact: true }).first()).toHaveAttribute(
    "href",
    "/#components",
  )
  await expect(features.getByRole("link")).toHaveCount(6)
  for (const [library, topic] of [
    ["uicontext", "components"],
    ["effectcn", "effectcn"],
  ]) {
    await page.locator(`input[value="${library}"]`).check()
    for (const slug of [
      "account",
      "organizations",
      "admin",
      "theme",
      "theme-switcher",
      "localization",
    ]) {
      const path = `/${topic}/${slug}/`
      await expect(features.locator(`a[href="${path}"]`)).toHaveCount(1)
      expect((await page.request.get(path)).status()).toBe(200)
    }
    await expect(page.locator("#preview iframe")).toHaveAttribute(
      "title",
      `${library === "uicontext" ? "UiContext" : "effectcn"} account preview`,
    )
    const preview = page.frameLocator(`#preview iframe[src^="/installed/${library}/"]`)
    for (const [state, item] of [
      ["Sign up", "sign-up"],
      ["Session", "session"],
      ["Sign in", "sign-in"],
    ]) {
      await page.getByRole("button", { name: `Preview ${state}`, exact: true }).click()
      await expect(preview.locator('[aria-label="Example state"]')).toHaveCount(0)
      await expect(page.locator(".command code")).toContainText(`${library}/${item}`)
    }
    await expect(page.locator(".start")).toHaveAttribute("href", `/${topic}/getting-started/`)
  }
})

test("roadmap groups work by status and counts its cards", { skip: !baseURL }, async (t) => {
  const { chromium, expect } = require("@playwright/test")
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ baseURL })
  await page.goto("/")
  await page.getByRole("link", { name: "Roadmap", exact: true }).first().click()
  await expect(page).toHaveURL(new URL("/roadmap/", baseURL).href)
  await expect(page.locator("h1")).toHaveText("Roadmap")
  const board = page.locator("#roadmap")
  const lists = board.getByRole("list")
  await expect(lists).toHaveCount(3)
  for (const [index, status] of ["To do", "In progress", "Done"].entries()) {
    const count = await lists.nth(index).getByRole("listitem").count()
    await expect(board.locator("h2").nth(index)).toHaveText(`${status} ${count}`)
  }
  const cards = (index) => lists.nth(index).getByRole("listitem")
  await expect(cards(0)).toContainText([
    "Verify the original UiContext Input registry snapshot",
    "Confirm redistribution rights for effectcn controls",
    "Production readiness",
    "Release",
  ])
  await expect(cards(1)).toHaveText([
    "Method and property tables for feature APIs and Qadi (in review)",
    "Mobile People filters and member actions (in review)",
    "Standalone launchers and prebuilt demos for UiContext and effectcn (in review)",
    "SQLite and PostgreSQL storage with Effect SQL (in review)",
  ])
  await expect(board.getByRole("listitem").filter({ hasText: "audit" })).toHaveCount(1)
  await expect(cards(2)).toContainText([
    "Account",
    "profile schema",
    "UserButton",
    "workspace switching",
    "verified invitations",
    "ownership",
    "Qadi",
    "Admin",
    "custom fields",
    "session revocation",
    "themes",
    "granular",
    "Visual and functional audit on desktop and mobile",
  ])
  const backlog = page.getByRole("region", { name: "Beyond the MVP" })
  for (const idea of ["Passkeys", "Member identities"]) {
    await expect(board).not.toContainText(idea)
    await expect(backlog).toContainText(idea)
  }
  await page.setViewportSize({ width: 320, height: 760 })
  for (const name of ["Roadmap", "Docs"]) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible()
  }
  expect(await board.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test(
  "the topic selector follows the sidebar theme and leaves room for navigation",
  { skip: !baseURL },
  async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    for (const colorScheme of ["light", "dark"]) {
      const page = await browser.newPage({ baseURL, colorScheme })
      await page.goto("/components/")
      const topic = page.locator("starlight-sidebar-topics-dropdown")
      const button = topic.getByRole("button")
      const first = page.locator("#nova-sidebar-nav a.large").first()
      const reference = page
        .locator('#nova-sidebar-nav a[href="/reference/"]')
        .filter({ visible: true })
      await expect(reference).toHaveText("Reference")
      const sidebar = page.locator("#nova-sidebar-nav")
      const checkOrder = async () => {
        await expect(sidebar.locator('a[href="/"]')).toHaveCount(0)
        await expect(sidebar.locator('a[href$="/localization/"]')).toHaveCount(1)
        await expect(sidebar.locator("a").last()).toHaveAttribute("href", "/reference/")
      }
      await checkOrder()
      const trigger = await button.boundingBox()
      expect((await first.boundingBox()).y - trigger.y - trigger.height).toBeGreaterThanOrEqual(16)
      expect(await button.evaluate((el) => getComputedStyle(el, "::before").content)).toBe("none")
      await button.press("Enter")
      const current = topic.getByRole("link", { name: "UiContext" })
      await expect(current).toHaveCSS(
        "background-color",
        await page
          .locator('#nova-sidebar-nav a.large[aria-current="page"]')
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      )
      await topic.getByRole("link", { name: "effectcn" }).click()
      await expect(button).toHaveText("effectcn")
      await checkOrder()
      await button.click()
      await expect(topic.getByRole("link", { name: "Reference", includeHidden: true })).toHaveCount(
        0,
      )
      await button.click()
      await reference.click()
      await expect(reference).toHaveAttribute("aria-current", "page")
      await expect(page.locator("h1")).toHaveText("API overview")
      for (const slug of ["core", "account", "authorization", "admin", "organizations"]) {
        await expect(page.locator(`#nova-sidebar-nav a[href="/reference/${slug}/"]`)).toBeVisible()
      }
      await expect(button).toHaveText("effectcn")
      await page.locator('#nova-sidebar-nav a[href="/reference/account/"]').click()
      await page.reload()
      await expect(button).toHaveText("effectcn")
      await button.click()
      await expect(topic.getByRole("link")).toHaveCount(2)
      await expect(topic.locator(".starlight-sidebar-topics-dropdown-current-item")).toHaveText(
        "effectcn",
      )
      await topic.getByRole("link", { name: "effectcn" }).click()
      await expect(button).toHaveText("effectcn")
      await button.press("Enter")
      await topic.getByRole("link", { name: "UiContext" }).click()
      await expect(button).toHaveText("UiContext")
      await page.setViewportSize({ width: 320, height: 800 })
      await page.getByRole("button", { name: "Menu", exact: true }).click()
      await reference.scrollIntoViewIfNeeded()
      await expect(reference).toBeInViewport()
      await reference.click()
      await expect(page.locator("h1")).toHaveText("API overview")
      await page.getByRole("button", { name: "Menu", exact: true }).click()
      await expect(button).toHaveText("UiContext")
      await page.locator('#nova-sidebar-nav a[href="/reference/core/"]').click()
      await expect(page.locator("h1")).toHaveText("Core")
      await page.close()
    }
  },
)

test(
  "Reference links API symbols to their owners and Qadi to Core",
  { skip: !baseURL },
  async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL })
    const content = page.locator(".sl-markdown-content").first()
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto("/reference/")
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const symbols = content.locator('a[href*="#"]')
      const links = await symbols.evaluateAll((items) => items.map((a) => [a.pathname, a.hash]))
      const names = await symbols.allTextContents()
      for (const name of [
        "Qadi.resolveRoleGraph",
        "Qadi.check",
        "Qadi.flattenPermissions",
        "Qadi.currentSubjectLayer",
        "Qadi.EvaluationServicesNone",
        "Account.validate",
        "AccountClient.signOutOutcome",
        "AccountServer.ownAddress",
        "makeProfile",
        "makeAccountClient",
        "makeAccountServer",
        "verifyExistingEmail",
        "Privileges.make",
        "Membership.ResolveRoles",
        "Operations.make",
        "TransactionGuard.withSchemaLock",
        "operations.restore",
        "sessions.revokeSession",
        "editor.applyRole",
      ]) {
        expect(names).toContain(name)
      }
      for (const slug of ["authorization", "core", "account", "admin", "organizations"]) {
        const path = `/reference/${slug}/`
        const targets = links.filter(([url]) => url === path)
        expect(targets.length, path).toBeGreaterThan(0)
        expect((await page.goto(path)).status()).toBe(200)
        if (slug === "account") {
          await expect(content).toContainText("@yielded/auth")
          for (const method of ["AuthContract.make", "Client.make", "Auth.make"]) {
            await expect(content).toContainText(method)
          }
          await expect(content).not.toContainText(
            /Account(?:Client)?\.make|AccountServer\.verifyExistingEmail/,
          )
        }
        if (slug === "admin" || slug === "organizations") {
          const module = slug === "admin" ? "Privileges" : "Operations"
          await expect(content).toContainText(`@effect-auth-ui/${slug}/${module}`)
          await expect(content).not.toContainText(`@effect-auth-ui/${slug}/Qadi`)
          await expect(content).toContainText("@qadi/core")
        }
        const tables = content.locator("table")
        expect(await tables.count(), path).toBeGreaterThan(0)
        await expect(
          content
            .locator("th")
            .filter({ hasText: /^Property$/ })
            .first(),
        ).toBeVisible()
        await expect(
          content
            .locator("th")
            .filter({ hasText: /^Type$/ })
            .first(),
        ).toBeVisible()
        for (const table of await tables.all()) {
          expect(
            await table.evaluate((el) => el.scrollWidth - el.clientWidth),
            path,
          ).toBeLessThanOrEqual(1)
        }
        for (const [, hash] of targets) {
          await expect(page.locator(hash)).toBeVisible()
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      }
      await page.goto("/reference/authorization/")
      await expect(page.locator("h1")).toHaveText("Authorization (Qadi)")
      await expect(content).toContainText("@qadi/core")
      await expect(content).not.toContainText("@effect-auth-ui/authorization")
      for (const name of ["service.check", "requirePermission"]) {
        await content.getByRole("link", { name, exact: true }).first().click()
        expect(new URL(page.url()).pathname).toBe("/reference/core/")
        await expect(page.locator(new URL(page.url()).hash)).toContainText(name)
        await page.goBack()
      }
    }
  },
)

for (const [view, selector, rows] of [
  ["admin-user-list", ".admin-users", 25],
  ["organization-members", ".org-members", 10],
  ["organization-invitations", ".org-invitations", 10],
  ["organization-role-editor", "section.org-roles", 10],
]) {
  test(`installed directory demo: ${view}`, { skip: !baseURL }, async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.startsWith("/auth/")) errors.push(req.method())
    })
    for (const topic of ["components", "effectcn"]) {
      await page.goto(`/${topic}/${view}/`)
      const frame = page.frameLocator(`iframe[src$="?view=${view}"]`)
      const table = frame.locator(selector)
      const count = (n) => expect(table.locator("tbody tr")).toHaveCount(n)
      const button = (name) => frame.getByRole("button", { name, exact: true })
      const choose = async (name, label) => {
        const control = frame.getByRole("combobox", { name, exact: true })
        if (await control.evaluate((el) => el instanceof HTMLSelectElement))
          await control.selectOption({ label })
        else {
          await control.click()
          await frame.getByRole("option", { name: label, exact: true }).click()
        }
      }
      await count(rows)
      {
        const footer = table.locator("footer.admin-paging, footer.org-paging")
        await expect(footer).toBeVisible()
        expect(
          await footer.evaluate(
            (el) =>
              !!(
                el.closest("section").querySelector("table").compareDocumentPosition(el) &
                Node.DOCUMENT_POSITION_FOLLOWING
              ),
          ),
        ).toBe(true)
      }
      // Resize the directory independently of its host viewport.
      for (const width of [720, 390]) {
        await table.evaluate((el, width) => (el.style.width = `${width}px`), width)
        const navigation = table.locator("footer")
        const navButtons = navigation.getByRole("button", { name: /^(Previous|Next)( page)?$/ })
        const centers = await navButtons.evaluateAll((buttons) =>
          buttons.map((button) => {
            const rect = button.getBoundingClientRect()
            return rect.top + rect.height / 2
          }),
        )
        expect(centers).toHaveLength(2)
        expect(Math.abs(centers[0] - centers[1])).toBeLessThan(2)
        if (view === "organization-members") {
          const search = table.getByRole("searchbox")
          const spare = await search.evaluate((input) => {
            const style = getComputedStyle(input)
            const ctx = document.createElement("canvas").getContext("2d")
            ctx.font = getComputedStyle(input, "::placeholder").font
            return (
              input.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight) -
              ctx.measureText(input.placeholder).width
            )
          })
          expect(spare, `${topic} search at ${width}`).toBeGreaterThanOrEqual(0)
          const size = navigation.getByRole("combobox", { name: "Members per page" })
          const control = await size.boundingBox()
          expect(control.width).toBeLessThanOrEqual(96)
          const caption = await navigation
            .locator("div > span")
            .filter({ hasText: /^Members per page$/ })
            .first()
            .boundingBox()
          expect(
            Math.abs(control.y + control.height / 2 - caption.y - caption.height / 2),
          ).toBeLessThan(2)
          const checks = await table
            .getByRole("checkbox")
            .evaluateAll((boxes) => boxes.map((box) => box.getBoundingClientRect().top))
          expect(checks).toHaveLength(2)
          expect(checks[0]).toBe(checks[1])
        }
      }
      await table.evaluate((el) => el.style.removeProperty("width"))
      for (const width of [1280, 375, 320]) {
        await page.setViewportSize({ width, height: 800 })
        await expect
          .poll(() =>
            frame
              .locator("html")
              .evaluate((el) => [
                el.scrollWidth <= el.clientWidth,
                el.scrollHeight <= el.clientHeight,
              ]),
          )
          .toEqual([true, true])
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBe(true)
      }
      const roles = view === "organization-role-editor"
      const next = button(roles ? "Next page" : "Next")
      await next.click()
      await count(
        roles ? 4 : view === "admin-user-list" ? 11 : view === "organization-members" ? 10 : 6,
      )
      if (view === "admin-user-list") {
        await expect(next).toBeDisabled()
        await choose("Search in", "Email")
        await choose("Match", "Exact")
        await choose("Sort by", "Newest first")
        await frame.getByRole("searchbox").fill("sam@example.test")
        await button("Search").click()
        await count(1)
        await expect(table.getByText("Sam Lee", { exact: true })).toBeVisible()
        await button("Reset").click()
        await count(25)
        await choose("Status", "Not active")
        await expect(table.locator("tbody tr").first()).toBeVisible()
        await expect(table.locator("tbody tr").last()).not.toContainText(
          /\bactive\b(?!.*inactive)/i,
        )
      } else if (view === "organization-members") {
        await expect(frame.getByText("11–20 of 27", { exact: true })).toBeVisible()
        await choose("Members per page", "20")
        await count(20)
        await frame.getByRole("checkbox", { name: "Email", exact: true }).uncheck()
        await expect(table.getByRole("columnheader", { name: "Email" })).toHaveCount(0)
        await choose("Members per page", "50")
        await count(27)
      } else if (view === "organization-invitations") {
        await choose("Filter by status", "Accepted")
        await expect(table.locator("tbody tr").first()).toBeVisible()
        await expect(button("Resend invitation")).toHaveCount(0)
        await choose("Filter by status", "Pending")
        await count(10)
        await button("Resend invitation").first().click()
      } else {
        const roleId = frame.getByLabel("Role ID", { exact: true })
        await expect(roleId).toHaveCount(0)
        await button("New role").click()
        await expect(roleId).toHaveValue("")
        await expect(table.locator("table")).toHaveCount(0)
        await button("Back to roles").click()
        await count(4)
        await frame.getByLabel("Search by role ID", { exact: true }).fill("reader")
        await choose("Effective resource", "reports")
        await button("reader").click()
        await expect(roleId).toHaveValue("reader")
        await button("Back to roles").click()
        await expect(frame.getByRole("searchbox")).toHaveValue("reader")
        await expect(button("reader")).toBeFocused()
      }
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect(page.getByRole("tab", { name: "Code", exact: true }).first()).toBeVisible()
      await expect(page.locator("main")).not.toContainText("This preview uses fictional data.")
      expect(errors).toEqual([])
    }
  })
}

test(
  "installed settings and organization tabs navigate to their own content",
  { skip: !baseURL },
  async (t) => {
    const { chromium, expect } = require("@playwright/test")
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } })
    for (const topic of ["components", "effectcn"]) {
      for (const [view, sections] of [
        ["settings", ["Account", "Security", "Organizations"]],
        ["organization-tabs", ["Settings", "People", "Roles"]],
      ]) {
        await page.goto(`/${topic}/${view}/`)
        const frame = page.frameLocator('iframe[src^="/installed/"]')
        for (const [index, name] of sections.entries()) {
          const tab = frame.getByRole("tab", { name, exact: true })
          if (index === 1) {
            await frame.getByRole("tab", { name: sections[0], exact: true }).press("ArrowRight")
            await tab.press("Enter")
          }
          if (index === 2) await tab.click()
          await expect(tab).toHaveAttribute("aria-selected", "true")
          if (view === "settings")
            await expect(tab.locator('svg[aria-hidden="true"]')).toBeVisible()
          await expect(frame.getByRole("heading", { name, exact: true })).toBeVisible()
          const panel = frame.getByRole("tabpanel", { name, exact: true })
          await expect(panel).toHaveAttribute("aria-owns", "section-preview")
          await expect(frame.locator("#section-preview a")).toHaveAttribute(
            "href",
            new RegExp(`^/${topic}/`),
          )
        }
        await frame.locator("html").evaluate(() => history.back())
        await expect(frame.getByRole("heading", { name: sections[1], exact: true })).toBeVisible()
      }
    }
  },
)
