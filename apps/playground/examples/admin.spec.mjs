import { pickUserAction } from "./user-menu.mjs"
import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test, expect } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createAdminHandler } from "../src/server/admin.ts"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: inspect, transfer privileges and revoke access`, async ({ page, browser }) => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "admin-ui-"))
    const origin = `https://${host}:${port + 20}`
    const filename = join(dir.path, "test.sqlite")
    const auth = createAdminHandler({ filename, origin })
    const server = await serve(port + 20, auth.fetch, name)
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
      const login = await register(member, "bob")
      using db = new DatabaseSync(filename)
      db.prepare("INSERT INTO eau_global_admins SELECT id FROM members WHERE email = ?").run(
        "alice@example.test",
      )
      const seed = db.prepare(
        "INSERT INTO members (id, displayName, email, status, revision) VALUES (?, 'Tie', ?, 'active', 'fixture')",
      )
      for (let i = 26; i >= 1; i--) {
        const id = "tie" + String(i).padStart(2, "0")
        seed.run(id, id + "@example.test")
      }
      await page.setViewportSize({ width: 360, height: 800 })
      const open = async (p) => pickUserAction(p, /Administration/)
      await open(page)
      const search = page.getByLabel("Search users")
      const directory = page.locator(".admin-users")
      await expect(directory.getByText("1–25 of 28")).toBeVisible()
      await expect(directory.getByRole("columnheader", { name: "Roles" })).toBeVisible()
      await expect(directory.getByText("Administrator", { exact: true })).toBeVisible()
      await expect(directory.getByRole("columnheader", { name: "Created" })).toBeVisible()
      await directory.getByLabel("Sort by").selectOption("newest")
      await expect(directory.getByRole("row").nth(1)).toContainText("bob@example.test")
      await directory.getByLabel("Sort by").selectOption("oldest")
      await expect(directory.getByRole("row").nth(1)).toContainText("alice@example.test")
      await search.fill("tie")
      await search.press("Enter")
      await expect(directory.getByText("1–25 of 26")).toBeVisible()
      await button(directory, "Next").click()
      await expect(directory.getByText("26–26 of 26")).toBeVisible()
      await expect(directory.getByText("tie26@example.test")).toBeVisible()
      await expect(button(directory, "Next")).toBeDisabled()
      await button(directory, "Previous").click()
      await expect(directory.getByText("tie01@example.test")).toBeVisible()
      await button(directory, "Next").click()
      await expect(directory.getByText("26–26 of 26")).toBeVisible()
      await directory.getByLabel("Sort by").selectOption("emailDesc")
      await expect(directory.getByText("1–25 of 26")).toBeVisible()
      await expect(directory.getByRole("row").nth(1)).toContainText("tie26@example.test")
      await directory.getByLabel("Status").selectOption("inactive")
      await expect(directory.getByText("0–0 of 0")).toBeVisible()
      await button(directory, "Reset").click()
      await expect(directory.getByText("1–25 of 28")).toBeVisible()
      await search.fill("bob")
      await search.press("Enter")
      await expect(page.locator("#app").getByText("alice@example.test")).toHaveCount(0)
      const users = page.getByRole("table", { name: "Users", exact: true })
      await expect(users).toBeVisible()
      await expect(users.getByRole("columnheader", { name: "Status" })).toBeVisible()
      const inspect = users.getByRole("button", { name: /bob@example\.test/ })
      await inspect.click()
      // The modal makes the directory inert while the selected row remains current.
      const selected =
        name === "example-effectcn"
          ? page.locator('.admin-users button[aria-label*="bob@example.test"]')
          : inspect
      await expect(selected).toHaveAttribute("aria-current", "true")
      await expect(page.getByText("example.test", { exact: true })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      const change = async (label) => {
        await button(page, label).click()
        await button(page, "Confirm").click()
      }
      await button(page, "Grant admin").click()
      if (name === "example-effectcn") {
        await expect(button(page, "Close")).toBeDisabled()
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog")).toBeVisible()
      }
      await button(page, "Cancel").click()
      await open(member)
      await expect(member.getByRole("status")).toContainText("Administrator access required")
      await change("Grant admin")
      await expect(button(page, "Remove admin")).toBeVisible()
      await member.reload()
      await expect(member.getByText("alice@example.test")).toBeVisible()
      await change("Remove admin")
      await expect(button(page, "Grant admin")).toBeVisible()
      await button(member, "Search").click()
      await expect(member.getByRole("status")).toContainText("Administrator access required")
      await expect(member.getByText("alice@example.test")).toHaveCount(0)
      await page.getByRole("tab", { name: "Sessions" }).click()
      await change("Revoke session")
      await expect(page.getByText("No sessions found.")).toBeVisible()
      await member.goto(origin + "/auth/sign-in")
      await login()
      if (name === "example-effectcn") {
        await page.keyboard.press("Escape")
        await expect(inspect).toBeFocused()
        await expect(search).toHaveValue("bob")
      }
      await inspect.click()
      await page.getByRole("tab", { name: "Sessions" }).click()
      await change("Revoke all sessions")
      await expect(page.getByText("No sessions found.")).toBeVisible()
      await member.reload()
      await expect(member.getByRole("heading", { name: "Sign in" })).toBeVisible()
    } finally {
      await member.close()
      await server.close()
      await auth.close()
    }
  })
}
