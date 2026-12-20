import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"

// The local inspector uses Streamable HTTP. Negotiate a fresh MCP session for each app.
async function connect(port) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  }
  let id = 0
  async function send(method, params, notification = false) {
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: ++id }),
        method,
        params,
      }),
    })
    assert.ok(response.ok)
    if (notification) return
    if (method === "initialize") headers["Mcp-Session-Id"] = response.headers.get("Mcp-Session-Id")
    const text = await response.text()
    const data = text.split("\n").find((line) => line.startsWith("data:"))
    const message = JSON.parse(data ? data.slice(5) : text)
    assert.ok(!message.error)
    return message.result
  }
  await send("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "examples", version: "1" },
  })
  await send("notifications/initialized", {}, true)
  return async (name, args = {}) => {
    const result = await send("tools/call", { name, arguments: args })
    assert.ok(!result.isError)
    return (result.structuredContent ?? JSON.parse(result.content[0].text)).result
  }
}

for (const [variant, port] of [
  ["uicontext", 5577],
  ["effectcn", 5578],
]) {
  test(`${variant}: local development and optional inspector`, async () => {
    const root = new URL(`../apps/example-${variant}/`, import.meta.url)
    const require = createRequire(new URL("package.json", root))
    const { chromium, expect } = require("@playwright/test")
    const { launch } = await import(new URL("src/launch.ts", root))
    const inspector = port + 100
    const inspect = process.env.EXPECT_DEVTOOLS !== "0"
    process.env.EAU_INSPECT_PORT = String(inspector)
    const server = await launch({ dev: true, port })
    const { origin } = server
    let browser
    try {
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
      const page = await browser.newPage({ ignoreHTTPSErrors: true })
      page.setDefaultTimeout(15000)
      for (const path of ["/src/backend/account.ts", "/src/launch.ts", "/.data/probe.txt"]) {
        const response = await page.request.get(origin + path)
        assert.ok([403, 404].includes(response.status()), path)
      }
      const requests = []
      page.on("response", (response) => {
        if (response.url() === origin + "/auth/getSession") requests.push(response.status())
      })
      await page.goto(origin + "/?continue=account")
      await page.getByRole("button", { name: "Create account", exact: true }).click()
      const displayName = page.locator("#displayName")
      await expect(displayName).toBeVisible()
      const meta = page.locator('meta[name="effect-ui-devtools"]')
      assert.deepEqual(requests, [200])
      if (!inspect) {
        assert.equal(await meta.count(), 0)
        return
      }
      assert.equal(await meta.count(), 1)
      const call = await connect(inspector)
      const app = (await call("list_sessions")).find(
        (entry) => entry.connected && entry.app === "Account",
      )
      expect(app).toMatchObject({ app: "Account", connected: true, controllable: true })
      const { session } = app
      const [{ instance }] = await call("list_instances", { session })
      const log = () => call("list_entries", { session, instance })
      await expect.poll(async () => (await log()).rows.map((row) => row.label)).toContain("Switch")
      const { rows } = await log()
      expect(rows.map((row) => row.tag)).toEqual(
        expect.arrayContaining(["CommandStarted", "CommandEnded"]),
      )
      const { seq } = rows.find((row) => row.label === "Settled")
      expect((await call("get_state", { session, instance, at: seq })).model.page.screen).toBe(
        "login",
      )
      expect((await call("get_state", { session, instance })).model.page.screen).toBe("register")
      expect((await call("show_entry", { session, seq })).paused).toBe(seq)
      await expect(displayName).toBeHidden()
      expect((await call("resume", { session })).resumed).toBe(true)
      await expect(displayName).toBeVisible()
      expect(requests).toEqual([200])
    } finally {
      await browser?.close()
      await server.close()
    }
  })
}
