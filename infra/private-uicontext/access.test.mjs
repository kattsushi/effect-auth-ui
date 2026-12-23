import assert from "node:assert/strict"
import test from "node:test"
import { protect } from "./access.js"

const host = "private.example.test"
const env = { HOST: host }
const request = (path) =>
  new Request(`https://${host}${path}`, {
    headers: {
      "Cf-Access-Jwt-Assertion": "untrusted",
      cookie: "CF_Authorization=external; session=demo; __Host-eau-challenge=challenge",
    },
  })
const valid = {
  access: { aud: "app", getIdentity: async () => ({ email: "member@example.test" }) },
}

test("native Access is required for every private route before dispatch", async () => {
  let calls = 0
  const worker = protect(
    {
      fetch() {
        calls++
        return new Response("unexpected")
      },
    },
    {},
  )
  for (const path of ["/", "/assets/main.js", "/demo-challenge.js", "/auth/getSession"]) {
    for (const ctx of [
      {},
      { access: { ...valid.access, aud: "" } },
      { access: { aud: "app", getIdentity: async () => undefined } },
      {
        access: {
          aud: "app",
          getIdentity: async () => {
            throw Error("unavailable")
          },
        },
      },
    ]) {
      const r = await worker.fetch(request(path), env, ctx)
      assert.equal(r.status, 403)
      assert.equal(r.headers.get("cache-control"), "no-store")
      assert.equal(await r.text(), "")
    }
  }
  assert.equal(
    (await worker.fetch(request("/"), { HOST: "other.example.test" }, valid)).status,
    403,
  )
  assert.equal(calls, 0)
})

test("authorized requests retain app and challenge cookies, not Access credentials", async () => {
  const assets = {}
  const worker = protect(
    {
      fetch(req, bindings) {
        assert.equal(bindings.ASSETS, assets)
        assert.equal(req.headers.get("cookie"), "session=demo; __Host-eau-challenge=challenge")
        assert.equal(req.headers.has("Cf-Access-Jwt-Assertion"), false)
        return new Response("allowed")
      },
    },
    assets,
  )
  assert.equal(await (await worker.fetch(request("/"), env, valid)).text(), "allowed")
})
