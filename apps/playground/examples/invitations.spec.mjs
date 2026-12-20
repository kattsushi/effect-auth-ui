import { openOrganizations } from "./user-menu.mjs"
import { expect, test } from "@playwright/test"
import { examples, serve } from "../src/preview.ts"
import { createCombinedHandler } from "../src/server/combined.ts"
import { makeTestInbox } from "../src/server/test-inbox.ts"

const button = (page, name) => page.getByRole("button", { name, exact: true })

async function register(page, origin, name) {
  const password = crypto.randomUUID()
  const credentials = async () => {
    await page.getByLabel("Email").fill(`${name}@example.test`)
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.getByLabel("Password", { exact: true }).press("Enter")
  }
  await page.goto(origin + "/auth/sign-in")
  await page.getByRole("link", { name: "Create account" }).click()
  await page.getByLabel("Display name").fill(name)
  await credentials()
  await expect(page.getByRole("status")).toContainText("Registration received")
  await credentials()
  await expect(page.locator(".settings-page .appearance")).toBeVisible()
  await openOrganizations(page)
}

async function createOrganization(page, name) {
  await button(page, "Create organization").click()
  await page.getByLabel("Organization name").fill(name)
  await page
    .getByRole("form", { name: "Create organization" })
    .getByRole("button", { name: "Create organization" })
    .click()
  await expect(page.getByRole("button", { name: `Select ${name}` })).toBeEnabled()
}

for (const [name, { host, port }] of Object.entries(examples)) {
  test(`${name}: verify and accept an invitation without switching accounts`, async ({
    page,
    browser,
  }) => {
    test.skip(process.env.EAU_TEST_INBOX !== "1", "Requires the disposable local test inbox")
    const origin = `https://${host}:${port + 40}`
    const inbox = makeTestInbox(origin)
    const auth = createCombinedHandler({
      origin,
      filename: ":memory:",
      delivery: inbox.delivery,
      organizationOptions: { allowSlug: true },
    })
    const server = await serve(
      port + 40,
      async (request) =>
        new URL(request.url).pathname === "/auth/_test/inbox"
          ? inbox.read(request)
          : auth.fetch(request),
      name,
    )
    const recipientContext = await browser.newContext({ ignoreHTTPSErrors: true })
    const recipient = await recipientContext.newPage()
    try {
      await register(page, origin, "manager")
      await createOrganization(page, "Studio")
      await page.getByRole("button", { name: /^Manage Studio/ }).click()
      await page.getByRole("tab", { name: "People" }).click()
      const address = page.getByLabel("Invite by email", { exact: true })
      await button(page, "Invite a member").click()
      await address.fill("unused@example.test")
      await button(page, "Send invitation").click()
      const revoke = button(page, "Revoke invitation")
      await expect(revoke).toBeEnabled()
      await Promise.all([
        page.waitForEvent("dialog").then((dialog) => dialog.dismiss()),
        revoke.click(),
      ])
      await expect(revoke).toBeEnabled()
      await Promise.all([
        page.waitForEvent("dialog").then((dialog) => dialog.accept()),
        revoke.click(),
      ])
      await expect(revoke).toHaveCount(0)
      await button(page, "Invite a member").click()
      await address.fill("recipient@example.test")
      await page.getByRole("checkbox", { name: "member", exact: true }).check()
      await button(page, "Send invitation").click()
      await expect(revoke).toBeEnabled()

      await button(page, "Resend invitation").click()
      const delivery = page.getByText("Notification accepted for delivery.", { exact: true })
      await expect(delivery).toBeVisible()
      await expect(delivery).toHaveCount(1)
      const notifications = page.locator("#auth-toasts")
      await expect(notifications).toHaveCount(1)
      await expect(
        notifications
          .getByRole("dialog")
          .filter({ hasText: "Notification accepted for delivery." }),
      ).toHaveCount(1)
      const toast = notifications.getByRole("dialog")
      await expect(toast).toHaveCount(1)
      await expect(notifications.locator("[data-toast-viewport]")).toHaveCount(
        name === "example-uicontext" ? 1 : 0,
      )
      if (name === "example-effectcn") {
        await expect(notifications.getByRole("region", { name: "Notifications" })).toHaveAttribute(
          "data-side",
          /^(top|bottom)$/,
        )
      }
      await toast.getByRole("button").click()
      await expect(delivery).toHaveCount(0)
      await register(recipient, origin, "recipient")
      await createOrganization(recipient, "Existing")
      const existing = recipient.getByRole("button", { name: /^Select Existing/ })
      await existing.click()
      await expect(existing).toHaveAttribute("aria-current", "true")
      const accept = button(recipient, "Accept invitation")
      await expect(accept).toHaveCount(0)
      await button(recipient, "Send verification code").click()
      const input = recipient.getByLabel("Verification code", { exact: true })
      await expect(input).toHaveAttribute("autocomplete", "one-time-code")
      const mailbox = await recipient.context().newPage()
      await mailbox.goto(origin + "/auth/_test/inbox")
      const readMail = () => mailbox.locator("body").textContent()
      expect((await readMail()).includes("You have been invited to Studio")).toBe(true)
      const readCode = async () => (await readMail()).match(/\b\d{6}\b/u)?.[0]
      await expect
        .poll(async () => {
          await mailbox.reload()
          return Boolean(await readCode())
        })
        .toBe(true)
      await input.evaluate(
        (element, code) => {
          element.value = code
        },
        await readCode(),
      )
      await mailbox.close()
      await button(recipient, "Verify email").click()
      await expect(accept).toBeEnabled()
      await button(recipient, "Reject invitation").click()
      await expect(accept).toHaveCount(0)
      await expect(recipient.getByRole("button", { name: /^Select Studio/ })).toHaveCount(0)
      await page.reload()
      await button(page, "Invite a member").click()
      await address.fill("recipient@example.test")
      await page.getByRole("checkbox", { name: "member", exact: true }).check()
      await button(page, "Send invitation").click()
      await expect(revoke).toBeEnabled()
      await button(recipient, "Refresh invitations").click()
      await accept.click()
      await expect(accept).toHaveCount(0)
      await expect(recipient.getByRole("button", { name: /^Select Studio/ })).toBeEnabled()
      await recipient.reload()
      await expect(existing).toHaveAttribute("aria-current", "true")
      await page.reload()
      await expect(page.getByRole("tab", { name: "People" })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await expect(page.getByRole("list", { name: "Roles" })).toHaveText("member")
      await expect(button(page, "Grant ownership")).toHaveCount(1)
      await expect(revoke).toHaveCount(0)
    } finally {
      await recipientContext.close()
      await server.close()
      await auth.close()
    }
  })
}
