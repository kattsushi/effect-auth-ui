import { openOrganizations } from "./user-menu.mjs"
import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test, expect } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: separate active membership from global management`, async ({ page, browser }) => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "organizations-ui-"))
    const origin = `https://${host}:${port + 30}`
    const filename = join(dir.path, "test.sqlite")
    const auth = createCombinedHandler({
      filename,
      origin,
      roleEditor: { actions: ["reports.read", "reports.export", "members.manage"] },
      manageOrganizationRoles: true,
      organizationOptions: { allowSlug: true },
    })
    const server = await serve(port + 30, auth.fetch, name)
    const member = await browser.newPage({ ignoreHTTPSErrors: true })
    const button = (p, label) => p.getByRole("button", { name: label, exact: true })
    const register = async (p, first) => {
      const email = first + "@example.test",
        password = crypto.randomUUID()
      await p.goto(origin + "/auth/sign-in")
      await p.getByRole("link", { name: "Create account" }).click()
      await p.getByLabel("Display name").fill(first)
      const submit = async () => {
        await p.getByLabel("Email").fill(email)
        await p.getByLabel("Password", { exact: true }).fill(password)
        await p.getByLabel("Password", { exact: true }).press("Enter")
        await expect(p.locator(".settings-page .appearance")).toBeVisible()
      }
      await p.getByLabel("Email").fill(email)
      await p.getByLabel("Password", { exact: true }).fill(password)
      await p.getByLabel("Password", { exact: true }).press("Enter")
      await expect(p.getByRole("status")).toContainText("Registration received")
      await submit()
      return submit
    }
    try {
      await register(page, "alice")
      await register(member, "bob")
      using db = new DatabaseSync(filename)
      db.prepare("INSERT INTO eau_global_admins SELECT id FROM members WHERE email = ?").run(
        "alice@example.test",
      )
      const open = (p) => openOrganizations(p)
      await member.setViewportSize({ width: 360, height: 800 })
      const create = member.locator(".org-create button[aria-expanded]")
      const loading = Promise.withResolvers()
      await member.route("**/auth/organizations/list", async (route) => {
        await loading.promise
        await route.continue()
      })
      try {
        await open(member)
        await expect(create).toBeDisabled()
      } finally {
        loading.resolve()
      }
      await expect(create).toHaveAttribute("aria-expanded", "false")
      await expect(member.getByLabel("Organization name")).toHaveCount(0)
      await expect(create).toBeEnabled()
      await create.press("Enter")
      await expect(create).toHaveAttribute("aria-expanded", "true")
      await expect(member.getByLabel("Organization name")).toBeFocused()
      await member.keyboard.press("Escape")
      await expect(create).toBeFocused()
      await expect(create).toHaveAttribute("aria-expanded", "false")
      await create.click()
      await member.getByLabel("Organization name").fill("Studio")
      await member.getByLabel("URL slug (optional)").fill("studio-two")
      await member
        .getByRole("form", { name: "Create organization" })
        .getByRole("button", { name: "Create organization" })
        .click()
      const select = member.getByRole("button", { name: /^Select Studio/ })
      await expect(select).toBeEnabled()
      await expect(button(member.locator("#app"), "Personal account")).toHaveAttribute(
        "aria-current",
        "true",
      )
      await select.click()
      await expect(select).toHaveAttribute("aria-current", "true")
      await member.reload()
      await expect(select).toHaveAttribute("aria-current", "true")
      await member.getByRole("button", { name: /^Manage Studio/ }).click()
      await expect(member).toHaveURL(origin + "/organization/@studio-two/settings")
      await expect(member.getByLabel("Invite by email")).toHaveCount(0)
      await member.getByRole("tab", { name: "People" }).click()
      const members = member.locator(".org-members table")
      await expect(members).toBeVisible()
      await member.setViewportSize({ width: 360, height: 800 })
      await expect(members.getByRole("rowheader").first()).toHaveJSProperty("tagName", "TH")
      const identity = await members.getByRole("rowheader").first().boundingBox()
      expect(identity.width).toBeGreaterThan(240)
      expect(
        await members.evaluate((table) => table.getBoundingClientRect().right),
      ).toBeLessThanOrEqual(360)
      const invite = member.locator(".org-members .org-disclosure button[aria-expanded]")
      await expect(invite).toHaveAttribute("aria-expanded", "false")
      await expect(member.getByLabel("Invite by email")).toHaveCount(0)
      await invite.click()
      await expect(invite).toHaveAttribute("aria-expanded", "true")
      await expect(member.getByLabel("Invite by email")).toBeFocused()
      await expect(member.locator('.org-members form footer button[type="submit"]')).toBeVisible()
      const footer = await member.locator(".org-members form footer").boundingBox()
      const pending = await member.locator(".org-invitations > h2").boundingBox()
      if (name === "example-effectcn") {
        await expect(member.getByRole("dialog")).toBeVisible()
        expect(footer.x + footer.width).toBeLessThanOrEqual(360)
      } else expect(pending.y - footer.y - footer.height).toBeGreaterThanOrEqual(16)
      await member.setViewportSize({ width: 1280, height: 800 })
      await expect(member).toHaveURL(origin + "/organization/@studio-two/people")
      await expect(member.getByLabel("Invite by email")).toBeVisible()
      await expect(member.getByLabel("Role ID")).toHaveCount(0)
      await button(member, "Cancel").click()
      await expect(member.getByRole("dialog")).toHaveCount(0)
      await expect(invite).toBeFocused()
      await expect(invite).toHaveAttribute("aria-expanded", "false")

      await button(member, "Revoke ownership").click()
      await button(member, "Cancel").click()
      await button(member, "Revoke ownership").click()
      await button(member, "Confirm").click()
      await expect(member.getByText(/at least one active owner/i)).toBeVisible()
      expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await open(page)
      await page.getByLabel("Search by name or ID").fill("Studio")
      await button(page, "Search").click()
      await page.getByRole("button", { name: /^Manage Studio/ }).click()
      await expect(page).toHaveURL(/\/organization\/[a-zA-Z0-9_-]+\/settings$/)
      await page.getByRole("tab", { name: "People" }).click()
      await button(page, "Edit roles").click()
      for (const role of ["admin", "member"])
        await page.getByRole("checkbox", { name: role, exact: true }).check()
      await button(page, "Save roles").click()
      await expect(page.getByRole("list", { name: "Roles" }).getByRole("listitem")).toHaveCount(2)
      await expect(page.getByRole("banner").getByRole("button", { name: /alice/i })).toBeVisible()
      await expect(page.getByRole("button", { name: /^Select Studio/ })).toHaveCount(0)
      await member.reload()

      await expect(member.getByRole("list", { name: "Roles" }).getByRole("listitem")).toHaveCount(2)
      await member.getByRole("tab", { name: "Roles", exact: true }).click()
      await expect(member).toHaveURL(origin + "/organization/@studio-two/roles")
      const editor = member
        .locator("section")
        .filter({ has: member.getByRole("heading", { name: "Roles and permissions" }) })
        .last()
      const newRole = button(editor, "New role")
      const back = button(editor, "Back to roles")
      await expect(newRole).toBeVisible()
      await expect(editor.getByLabel("Role ID", { exact: true })).toHaveCount(0)
      await newRole.click()
      await expect(editor.getByRole("table")).toHaveCount(0)
      await expect(editor.getByLabel("Role ID", { exact: true })).toBeVisible()
      const custom = button(editor, "reporter")
      await editor.getByLabel("Role ID", { exact: true }).fill("reporter")
      await editor.getByLabel("reports.read", { exact: true }).check()
      await button(editor, "Review changes").click()
      await expect(editor.getByText("Members to update: 0")).toBeVisible()
      await expect(back).toBeDisabled()
      await button(editor, "Cancel").click()
      await expect(back).toBeEnabled()
      await expect(editor.getByLabel("Role ID", { exact: true })).toHaveValue("reporter")
      await expect(editor.getByLabel("reports.read", { exact: true })).toBeChecked()
      await back.click()
      await expect(newRole).toBeFocused()
      await expect(custom).toHaveCount(0)
      await newRole.click()
      await editor.getByLabel("Role ID", { exact: true }).fill("reporter")
      await editor.getByLabel("reports.read", { exact: true }).check()
      await button(editor, "Review changes").click()
      await member.route(
        "**/auth/organizations/applyRole",
        (route) => route.fulfill({ status: 409 }),
        { times: 1 },
      )
      await button(editor, "Confirm save").click()
      const conflict = "Nothing saved. Roles or their usage changed. Review the refreshed details."
      await expect(
        member.locator("#app").getByRole("status").filter({ hasText: conflict }),
      ).toBeVisible()
      await expect(member.locator("#auth-toasts")).not.toContainText(conflict)
      await expect(newRole).toBeVisible()
      await expect(custom).toHaveCount(0)
      await newRole.click()
      await editor.getByLabel("Role ID", { exact: true }).fill("reporter")
      await editor.getByLabel("reports.read", { exact: true }).check()
      await button(editor, "Review changes").click()
      await button(editor, "Confirm save").click()
      await expect(member.getByText("Change saved.", { exact: true })).toBeVisible()
      await custom.click()
      await expect(editor.getByLabel("Role ID", { exact: true })).toBeDisabled()
      await editor.getByLabel("reports.export", { exact: true }).check()
      await button(editor, "Review changes").click()
      await expect(editor.getByText("Affected roles: reporter")).toBeVisible()
      await button(editor, "Confirm save").click()
      await expect(member.getByText("Change saved.", { exact: true })).toBeVisible()
      await custom.click()
      await expect(editor.getByText("reports.export, reports.read", { exact: true })).toBeVisible()
      expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await member.reload()

      await custom.click()
      await expect(editor.getByLabel("reports.export", { exact: true })).toBeChecked()
      await button(editor, "Review deletion").click()
      await button(editor, "Confirm deletion").click()
      await expect(newRole).toBeVisible()
      await expect(custom).toHaveCount(0)
      await member.getByRole("link", { name: "Organizations", exact: true }).click()
      await expect(select).toHaveAttribute("aria-current", "true")
      await button(member.locator("#app"), "Personal account").click()
      await expect(select).toBeEnabled()
    } finally {
      await member.close()
      await server.close()
      await auth.close()
    }
  })
}
