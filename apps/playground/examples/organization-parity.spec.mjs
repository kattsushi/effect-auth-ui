import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"
import { openOrganizations } from "./user-menu.mjs"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: routed organization drafts and People controls`, async ({ page }) => {
    const origin = `https://${host}:${port + 235}`
    const auth = createCombinedHandler({
      origin,
      filename: ":memory:",
      organizationOptions: { allowSlug: true },
    })
    const server = await serve(port + 235, auth.fetch, name, "auto")
    const button = (name) => page.getByRole("button", { name, exact: true })
    const choose = async (section, nameOfControl, label) => {
      const control = section.getByRole("combobox", { name: nameOfControl, exact: true })
      if (name === "example-uicontext") {
        await control.selectOption({ label })
        return
      }
      await control.click()
      await expect(control).toHaveAttribute("aria-expanded", "true")
      await page.getByRole("option", { name: label, exact: true }).click()
      await expect(control).toHaveAttribute("aria-expanded", "false")
      await expect(control).toHaveText(label)
    }
    const password = crypto.randomUUID()
    const submit = async () => {
      await page.getByLabel("Email").fill("manager@example.test")
      const field = page.getByLabel("Password", { exact: true })
      await field.fill(password)
      await field.press("Enter")
    }
    try {
      await page.goto(origin + "/auth/sign-in")
      await page.getByRole("link", { name: "Create account" }).click()
      await page.getByLabel("Display name").fill("Manager")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      await expect(page.locator(".settings-page .appearance")).toBeVisible()
      await openOrganizations(page)
      await button("Create organization").click()
      if (name === "example-effectcn")
        await expect(page.getByRole("dialog", { name: "Create organization" })).toBeVisible()
      const title = page.getByLabel("Organization name")
      const slug = page.getByLabel("URL slug (optional)")
      await title.fill("Café & Co.")
      await expect(slug).toHaveValue("cafe-co")
      await slug.fill("custom")
      await title.fill("Studio")
      await expect(slug).toHaveValue("custom")
      await page.locator(".org-create form button[type=submit]").click()
      const list = page.locator(".org-memberships")
      await expect(list).toContainText("@custom")
      await expect(list).not.toContainText("ID:")
      await expect(list.getByRole("button", { name: /^Select Studio/ })).toHaveAttribute(
        "aria-current",
        "false",
      )
      await list.getByRole("button", { name: /^Manage Studio/ }).click()
      await page.getByRole("tab", { name: "People" }).click()
      const members = page.locator(".org-members")
      const emailColumn = members.getByRole("checkbox", { name: "Email", exact: true })
      const emailCell = members.getByText("manager@example.test", { exact: true })
      await expect(emailCell).toBeVisible()
      await emailColumn.uncheck()
      await expect(emailCell).toHaveCount(0)
      await emailColumn.check()
      await expect(emailCell).toBeVisible()
      const search = members.getByRole("searchbox")
      await search.fill("missing-subject")
      await expect(members.getByRole("status")).toHaveText("No matching members.")
      await search.clear()
      await expect(button("Revoke ownership")).toBeEnabled()
      await choose(members, "Filter by role", "member")
      await expect(members.getByRole("status")).toHaveText("No matching members.")
      await choose(members, "Filter by role", "All roles")
      await button("Revoke ownership").click()
      await expect(search).toBeDisabled()
      await button("Cancel").click()
      await expect(search).toBeEnabled()
      await expect(page.getByText("No pending invitations.")).toBeVisible()
      const invite = members.getByRole("button", { name: "Invite a member" })
      const form = page.getByRole("form", { name: "Invite a member" })
      const address = form.getByLabel("Invite by email", { exact: true })
      const sends = []
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.endsWith("/invite")) sends.push(request)
      })
      await invite.click()
      await expect(address).toBeFocused()
      await address.fill("discard@example.test")
      await expect(button("Send invitation")).toBeEnabled()
      await expect(button("Cancel")).toHaveCount(1)
      await expect(form.locator("footer > button")).toHaveText(["Cancel", "Send invitation"])
      await expect(button("Cancel")).toHaveAttribute("type", "button")
      await button("Cancel").click()
      await expect(form).toBeHidden()
      await expect(invite).toBeFocused()
      await invite.click()
      await expect(address).toBeFocused()
      await expect(address).toHaveValue("")
      await address.press("Escape")
      await expect(form).toBeHidden()
      await expect(invite).toBeFocused()
      expect(sends).toHaveLength(0)
      for (const email of ["a@example.test", "z@example.test"]) {
        await invite.click()
        if (name === "example-effectcn")
          await expect(page.getByRole("dialog", { name: "Invite a member" })).toBeVisible()
        await page.getByLabel("Invite by email", { exact: true }).fill(email)
        if (email.startsWith("a"))
          await page.getByRole("checkbox", { name: "member", exact: true }).check()
        await button("Send invitation").click()
        await expect(page.getByRole("rowheader", { name: email })).toBeVisible()
      }
      expect(sends).toHaveLength(2)
      const pending = page.locator(".org-invitations")
      const rows = pending.getByRole("rowheader")
      await choose(pending, "Sort by", "Email A–Z")
      await expect(rows).toHaveText(["a@example.test", "z@example.test"])
      await choose(pending, "Filter by role", "member")
      await expect(rows).toHaveText(["a@example.test"])
      await pending.getByRole("searchbox").fill("z@")
      await expect(pending.getByRole("status")).toHaveText("No matching invitations.")
      await choose(pending, "Filter by role", "All roles")
      await expect(rows).toHaveText(["z@example.test"])
      await Promise.all([
        page.waitForEvent("dialog").then((dialog) => dialog.accept()),
        pending.getByRole("button", { name: "Revoke invitation", exact: true }).click(),
      ])
      await expect(rows).toHaveCount(0)
      await choose(pending, "Filter by status", "Revoked")
      await expect(rows).toHaveText(["z@example.test"])
      await expect(pending.getByRole("button", { name: "Resend invitation" })).toHaveCount(0)
      await choose(pending, "Filter by status", "Pending")
      await pending.getByRole("searchbox").fill("")
      await expect(rows).toHaveText(["a@example.test"])
      await expect(members.getByRole("rowheader")).toHaveCount(1)

      for (const [locale, sort, order] of [
        ["en", "Sort by", "Default order"],
        ["es", "Ordenar por", "Orden predeterminado"],
      ]) {
        await page.route(
          page.url(),
          (route) =>
            route.continue({
              headers: { ...route.request().headers(), "accept-language": locale },
            }),
          { times: 1 },
        )
        await page.reload()
        const controls = page.getByRole("combobox", { name: sort })
        const actions = members.locator("tbody .org-actions button")
        await expect(controls).toHaveCount(2)
        await expect(actions).toHaveCount(3)
        await checkPeopleLayout(page, members, controls, actions, locale, order)
      }
    } finally {
      await server.close()
      await auth.close()
    }
  })
}

async function checkPeopleLayout(page, members, controls, actions, locale, order) {
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() => document.fonts.ready)
    for (const control of await controls.all()) {
      await expect(control).toBeVisible()
      const label = await control.evaluate((element) => {
        if (!(element instanceof HTMLSelectElement)) {
          const value = element.querySelector("span")
          return { text: value.textContent, fits: value.scrollWidth <= value.clientWidth }
        }
        // Native selects don't expose the visible label's scroll width.
        const text = element.selectedOptions[0].label
        const style = getComputedStyle(element)
        const context = document.createElement("canvas").getContext("2d")
        context.font = style.font
        const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
        return { text, fits: context.measureText(text).width <= element.clientWidth - padding }
      })
      expect.soft(label, `${locale} ${width}px`).toEqual({ text: order, fits: true })
    }
    const fits = await members.getByRole("searchbox").evaluate((input) => {
      const style = getComputedStyle(input)
      const context = document.createElement("canvas").getContext("2d")
      context.font = getComputedStyle(input, "::placeholder").font
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      return context.measureText(input.placeholder).width <= input.clientWidth - padding
    })
    expect.soft(fits, `${locale} member search at ${width}px`).toBe(true)
    const footer = members.locator("footer.org-paging")
    await expect(footer).toBeVisible()
    const size = await footer.getByRole("combobox").boundingBox()
    expect(size.width).toBeLessThanOrEqual(96)
    const nav = await footer
      .locator(".org-page-nav button")
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top))
    expect(nav).toHaveLength(2)
    expect(nav[0]).toBe(nav[1])
    expect(await footer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    if (width === 1280) {
      await expect(members.locator("table")).toHaveCSS("display", "table")
      continue
    }
    const boxes = await actions.evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange()
        const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode()
        range.selectNodeContents(text)
        const { top, left, right, height } = button.getBoundingClientRect()
        return { top, left, right, height, lines: range.getClientRects().length }
      }),
    )
    for (const box of boxes) {
      expect(box.lines).toBe(1)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    if (width === 390) expect.soft(boxes[1].top).toBe(boxes[0].top)
  }
}
