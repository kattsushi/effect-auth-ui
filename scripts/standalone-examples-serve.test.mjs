import assert from "node:assert/strict"
import { mkdtempDisposable, readFile, readdir } from "node:fs/promises"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const root = (variant) => new URL(`../apps/example-${variant}/`, import.meta.url)

test("the example backend adapters stay in sync", async () => {
  const sources = async (variant) => {
    const dir = new URL("src/backend/", root(variant))
    const files = (await readdir(dir)).filter((name) => name.endsWith(".ts")).sort()
    return Promise.all(
      files.map(async (name) => [name, await readFile(new URL(name, dir), "utf8")]),
    )
  }
  assert.deepEqual(await sources("effectcn"), await sources("uicontext"))
})

for (const variant of ["uicontext", "effectcn"]) {
  test(`${variant}: prebuilt demo behind a TLS proxy`, async (t) => {
    const app = root(variant)
    const { scripts } = JSON.parse(await readFile(new URL("package.json", app), "utf8"))
    assert.equal(scripts.serve, "node src/serve.ts")
    const { serve } = await import(new URL("src/serve.ts", app))
    const dir = await mkdtempDisposable(join(tmpdir(), "demo-server-"))
    let server
    t.after(async () => {
      await server?.close()
      await dir.remove()
    })
    const filename = join(dir.path, "demo.sqlite")
    const host = `${variant}.invalid`
    const origin = `https://${host}`
    for (const invalid of ["", `http://${host}`, origin + "/", origin + "/demo"]) {
      await assert.rejects(serve({ origin: invalid, filename, port: 0 }), /EAU_ORIGIN/)
    }
    await assert.rejects(serve({ origin, filename: "relative.sqlite", port: 0 }), /EAU_DATABASE/)
    server = await serve({ origin, filename, port: 0, language: "es" })
    const send = (path, headers = {}, method = "GET") =>
      new Promise((resolve, reject) => {
        request(
          {
            host: "127.0.0.1",
            port: server.port,
            method,
            path,
            headers: { host, "x-forwarded-proto": "https", ...headers },
          },
          (res) => {
            let body = ""
            res.setEncoding("utf8").on("data", (chunk) => {
              body += chunk
            })
            res.on("end", () =>
              resolve({ status: res.statusCode, type: res.headers["content-type"], body }),
            )
          },
        )
          .on("error", reject)
          .end(method === "POST" ? "{}" : undefined)
      })
    const page = await send("/auth/sign-up")
    assert.equal(page.status, 200)
    assert.match(page.body, /<title>Cuenta<\/title>/)
    assert.doesNotMatch(page.body, /@vite|effect-ui-devtools/)
    for (const ext of ["css", "js"]) {
      const asset = page.body.match(new RegExp(`/assets/index-[\\w-]+\\.${ext}`))?.[0]
      assert.ok(asset)
      const response = await send(asset)
      assert.equal(response.status, 200)
      assert.match(response.type, ext === "js" ? /javascript/ : /css/)
    }
    for (const path of [
      "/src/serve.ts",
      "/.data/probe",
      "/assets/../package.json",
      "/assets/index.js.map",
      "/auth/_test/inbox",
      "/mcp",
    ]) {
      assert.equal((await send(path)).status, 404, path)
    }
    assert.equal((await send("/", { host: "other.invalid", "x-forwarded-host": host })).status, 403)
    assert.equal((await send("/", { "x-forwarded-proto": "http" })).status, 403)
    const session = await send(
      "/auth/getSession",
      {
        origin,
        "content-type": "application/json",
        "x-effect-auth-csrf": "1",
      },
      "POST",
    )
    assert.equal(session.status, 200)
    assert.deepEqual(JSON.parse(session.body), { _tag: "Success", value: null })
    for (const headers of [{}, { origin: "https://other.invalid" }]) {
      assert.equal((await send("/auth/passwordSignIn", headers, "POST")).status, 403)
    }
    assert.equal((await send("/auth/requireSession")).status, 400)
  })
}
