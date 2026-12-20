import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createAdminHandler } from "../src/server/admin.ts"
import { pickUserAction } from "./user-menu.mjs"

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: admin gates the directory and separates user details from sessions`, async ({
    page,
  }) => {
    const origin = `https://${host}:${port + 310}`
    const auth = createAdminHandler({ origin, filename: ":memory:" })
    const server = await serve(port + 310, auth.fetch, name, "en")
    try {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(origin + "/auth/sign-up")
      const password = crypto.randomUUID()
      const submit = async () => {
        await page.getByLabel("Email", { exact: true }).fill("member@example.test")
        const field = page.getByLabel("Password", { exact: true })
        await field.fill(password)
        await field.press("Enter")
      }
      await page.getByLabel("Display name").fill("Member")
      await submit()
      await expect(page.getByRole("status")).toContainText("Registration received")
      await submit()
      await expect(page.locator(".settings-page .appearance")).toBeVisible()
      const user = {
        subjectId: "1",
        displayName: "Ada",
        email: "ada@example.test",
        status: "Active",
      }
      const search = Promise.withResolvers()
      // A legacy host without paging still uses search and never invents a total.
      await page.route("**/auth/admin/page", (route) => route.fulfill({ status: 404 }))
      await page.route("**/auth/admin/search", (route) => search.resolve(route), { times: 1 })
      await page.route("**/auth/admin/detail", (route) =>
        route.fulfill({ json: { user, admin: false } }),
      )
      await page.route("**/auth/admin/sessions", (route) =>
        route.fulfill({ json: { sessions: [] } }),
      )
      await pickUserAction(page, /Administration/)
      const admin = page.locator(".admin")
      await expect(admin.getByRole("status")).toHaveText("Loading users…")
      await expect(admin.getByRole("searchbox")).toHaveCount(0)
      await (await search.promise).fulfill({ json: { users: [user] } })
      await expect(admin.getByRole("button", { name: "Next" })).toHaveCount(0)
      await admin.getByRole("button", { name: /ada@example.test/ }).click()
      const modal = name === "example-effectcn"
      const details = modal ? page.getByRole("dialog", { name: user.email }) : admin
      await expect(details).toBeVisible()
      const overview = details.getByRole("tab", { name: "Overview" })
      await expect(overview).toHaveAttribute("aria-selected", "true")
      await expect(
        details
          .getByRole("tabpanel", { name: "Overview" })
          .getByRole("button", { name: "Grant admin" }),
      ).toBeVisible()
      await expect(details.getByText("No sessions found.")).toBeHidden()
      await overview.press("ArrowRight")
      const sessions = details.getByRole("tab", { name: "Sessions" })
      await expect(sessions).toBeFocused()
      await sessions.press("Enter")
      await expect(details.getByRole("tabpanel", { name: "Sessions" })).toContainText(
        "No sessions found.",
      )
      await expect(details.getByRole("button", { name: "Grant admin" })).toHaveCount(0)
      if (name === "example-effectcn") {
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog")).toHaveCount(0)
        const inspect = admin.getByRole("button", { name: /ada@example.test/ })
        await expect(inspect).toBeFocused()
        await expect(inspect).toHaveAttribute("aria-current", "false")
        await inspect.click()
        await details.getByRole("button", { name: "Close" }).click()
        await expect(inspect).toBeFocused()
      }
      await admin.getByRole("button", { name: "Search", exact: true }).click()
      await expect(admin.getByRole("status")).toHaveText("Administrator access required.")
      await expect(admin.getByRole("searchbox")).toHaveCount(0)
      await expect(admin.getByRole("tablist")).toHaveCount(0)
      await expect(admin.getByText(user.email)).toHaveCount(0)
    } finally {
      await server.close()
      await auth.close()
    }
  })
}
