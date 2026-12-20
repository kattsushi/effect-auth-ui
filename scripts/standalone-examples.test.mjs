import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtempDisposable, readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

for (const [variant, port] of [
  ["uicontext", 5575],
  ["effectcn", 5576],
]) {
  const root = new URL(`../apps/example-${variant}/`, import.meta.url)
  test(`${variant}: local launchers and persistent HTTPS account`, async (t) => {
    const manifest = new URL("package.json", root)
    const { scripts } = JSON.parse(await readFile(manifest, "utf8"))
    for (const script of [scripts.start, scripts.dev]) {
      assert.doesNotMatch(script, /playground/)
      assert.match(script, /node src\/launch\.ts/)
    }
    const { launch } = await import(new URL("src/launch.ts", root))
    const require = createRequire(manifest)
    const { chromium } = require("@playwright/test")
    const Effect = require("effect/Effect")
    const Redacted = require("effect/Redacted")
    const dir = await mkdtempDisposable(join(tmpdir(), "standalone-example-"))
    let code
    const delivery = {
      send: (message) =>
        Effect.sync(() => {
          code = Redacted.value(message.text).match(/\b\d{6}\b/u)?.[0]
        }),
    }
    const name = `example-${variant}`
    const data = join(dir.path, "apps", name, ".data")
    await mkdir(data, { recursive: true, mode: 0o700 })
    const start = () => launch({ port, filename: join(data, "accounts.sqlite"), delivery })
    let server, browser
    t.after(async () => {
      await browser?.close()
      await server?.close()
      await dir.remove()
    })
    server = await start()
    const origin = `https://${variant}.localhost:${port}`
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const page = await browser.newPage({ ignoreHTTPSErrors: true })
    page.setDefaultTimeout(10000)
    await page.goto(origin + "/auth/sign-up")
    const status = (path = "requireSession") =>
      page.evaluate(async (path) => (await fetch("/auth/" + path)).status, path)
    assert.equal(await status("_test/inbox"), 404)
    const rejected = await page.request.post(origin + "/auth/passwordSignIn", {
      headers: { Origin: "https://foreign.invalid" },
    })
    assert.equal(rejected.status(), 403)
    const missingOrigin = await page.request.post(origin + "/auth/passwordSignIn")
    assert.equal(missingOrigin.status(), 403)
    const email = crypto.randomUUID() + "@example.test"
    const password = crypto.randomUUID()
    const submit = async (candidate = password) => {
      await page.getByLabel("Email").fill(email)
      const field = page.getByLabel("Password", { exact: true })
      await field.fill(candidate)
      await field.press("Enter")
    }
    for (const path of [
      "/.data/probe.txt",
      "/src/launch.ts",
      "/src/serve.ts",
      "/src/backend/api.ts",
    ]) {
      assert.equal((await page.request.get(origin + path)).status(), 404)
    }
    assert.equal(await page.locator('meta[name="effect-ui-devtools"]').count(), 0)
    await page.getByLabel("Display name").fill("Local demo")
    await submit("qwerty".repeat(3))
    await page.getByText("Choose a different password and try again.").waitFor()
    assert.equal(await status(), 400)
    await page.getByLabel("Display name").fill("Local demo")
    await submit()
    await page.getByText(/Registration received/).waitFor()
    assert.equal(await status(), 400)
    await submit()
    await page.waitForURL(origin + "/settings/account")
    assert.equal(await status(), 200)
    await server.close()
    server = await start()
    await page.reload()
    assert.equal(await status(), 200)
    await page.goto(origin + "/admin/users")
    await page.getByText(/Administrator access required/).waitFor()
    await page.goto(origin + "/settings/organizations")
    await page.getByRole("button", { name: "Send verification code" }).click()
    const input = page.getByLabel("Verification code", { exact: true })
    await input.waitFor()
    assert.ok(code)
    await input.evaluate((element, value) => {
      element.value = value
    }, code)
    await page.getByRole("button", { name: "Verify email" }).click()
    await page.getByRole("button", { name: "Refresh invitations" }).waitFor()
    await page.getByRole("button", { name: "Create organization", exact: true }).click()
    await page.getByLabel("Organization name").fill("Studio")
    await page
      .getByRole("form", { name: "Create organization" })
      .getByRole("button", {
        name: "Create organization",
      })
      .click()
    await page.getByRole("button", { name: /^Select Studio/ }).waitFor()

    const id = await page.evaluate(
      async () => (await (await fetch("/auth/requireSession")).json()).value.subjectId,
    )
    assert.ok(id)
    await server.close()
    const cli = fileURLToPath(new URL("./bootstrap-admin.mjs", import.meta.url))
    const bootstrap = () =>
      spawnSync(process.execPath, [cli, name, id], {
        cwd: dir.path,
        encoding: "utf8",
      })
    const first = bootstrap()
    assert.equal(first.status, 0)
    assert.equal(first.stdout, "First local administrator provisioned.\n")
    assert.equal(first.stderr, "")
    assert.equal(bootstrap().status, 1)
    server = await start()
    await page.goto(origin + "/admin/users")
    await page.getByLabel("Search users").waitFor()
    await page.goto(origin + "/settings/organizations")
    await page.getByRole("button", { name: /^Select Studio/ }).waitFor()
  })
}
