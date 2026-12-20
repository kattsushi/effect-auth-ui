import { spawn } from "node:child_process"
import { once } from "node:events"
import { createInterface } from "node:readline"
import { expect, test } from "@playwright/test"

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
    expect(response.ok).toBe(true)
    if (notification) return
    if (method === "initialize") headers["Mcp-Session-Id"] = response.headers.get("Mcp-Session-Id")
    const text = await response.text()
    const data = text.split("\n").find((line) => line.startsWith("data:"))
    const message = JSON.parse(data ? data.slice(5) : text)
    expect(message.error).toBeUndefined()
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
    expect(result.isError).not.toBe(true)
    return (result.structuredContent ?? JSON.parse(result.content[0].text)).result
  }
}

for (const [example, port, inspector] of [
  ["example-uicontext", 5175, 4774],
  ["example-effectcn", 5176, 4775],
]) {
  test(`${example} inspects commands and replays a view without repeating its request`, async ({
    page,
  }) => {
    const origin = `https://${example}.localhost:${port}`
    const child = spawn(process.execPath, ["src/dev.ts", example], {
      stdio: ["ignore", "pipe", "inherit"],
    })
    const exited = once(child, "exit")
    try {
      const lines = createInterface({ input: child.stdout })
      for await (const line of lines) {
        if (line === origin) break
      }
      expect(child.exitCode).toBeNull()
      const requests = []
      page.on("response", (response) => {
        if (response.url() === origin + "/auth/getSession") requests.push(response.status())
      })
      await page.goto(origin + "/?continue=account")
      await page.getByRole("button", { name: "Create account", exact: true }).click()
      const displayName = page.locator("#displayName")
      await expect(displayName).toBeVisible()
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
      child.kill("SIGTERM")
      await exited
    }
  })
}
