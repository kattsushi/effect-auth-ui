import { readFileSync } from "node:fs"
import closed from "../private-uicontext/closed.js"
import assert from "node:assert/strict"
import test from "node:test"
import { privateEffectcn, host } from "./pilot.js"

const origin = "https://effect-auth-ui-effectcn-private.andresdavid.workers.dev"
const env = { HOST: host, STAGE: "main", ACCESS_AUD: "expected" }
const ctx = {
  access: { aud: "expected", getIdentity: async () => ({ email: "demo@example.test" }) },
}

test("the effectcn pilot denies pages, assets and API before dispatch without matching native Access", async () => {
  let called = 0
  const worker = privateEffectcn(
    {
      fetch() {
        called++
        return new Response()
      },
    },
    {},
  )
  for (const path of ["/", "/assets/index.js", "/auth/requireSession"]) {
    for (const [bindings, context, url = origin] of [
      [env, {}],
      [env, { access: { ...ctx.access, aud: "another" } }],
      [{ ...env, ACCESS_AUD: undefined }, ctx],
      [{ ...env, ACCESS_AUD: " " }, { access: { ...ctx.access, aud: " " } }],
      [{ ...env, STAGE: "pr-1" }, ctx],
      [{ ...env, HOST: "other.invalid" }, ctx, "https://other.invalid"],
      [env, ctx, "http://" + host],
      [env, { access: { ...ctx.access, getIdentity: async () => null } }],
      [
        env,
        {
          access: {
            ...ctx.access,
            getIdentity: async () => {
              throw Error("unavailable")
            },
          },
        },
      ],
    ]) {
      const res = await worker.fetch(
        new Request(url + path, {
          headers: { "cf-access-authenticated-user-email": "demo@example.test" },
        }),
        bindings,
        context,
      )
      assert.equal(res.status, 403)
      assert.equal(res.headers.get("cache-control"), "no-store")
      assert.equal(await res.text(), "")
    }
  }
  assert.equal(called, 0)
})

test("only the effectcn backend receives the request and private assets, without Access headers or cookies", async () => {
  assert.equal("https://" + host, origin)
  const assets = {}
  const worker = privateEffectcn(
    {
      async fetch(request, bindings) {
        assert.equal(bindings.ASSETS, assets)
        assert.equal(request.headers.get("cookie"), "demo=ok")
        assert.equal(request.headers.has("cf-access-jwt-assertion"), false)
        assert.equal(request.headers.get("origin"), origin)
        assert.equal(await request.text(), "demo")
        return new Response("ok")
      },
    },
    assets,
  )
  const res = await worker.fetch(
    new Request(origin + "/auth/test", {
      method: "POST",
      body: "demo",
      headers: {
        origin,
        cookie: "CF_Authorization=unused; demo=ok",
        "cf-access-jwt-assertion": "ignored",
      },
    }),
    env,
    ctx,
  )
  assert.equal(await res.text(), "ok")
})

test("the initial stack can only upload the closed handler", async () => {
  const source = readFileSync(new URL("./alchemy.run.ts", import.meta.url), "utf8")
  assert.match(source, /stage !== "private"/)
  assert.match(source, /name: "effect-auth-ui-effectcn-private"/)
  assert.match(
    source,
    /main: fileURLToPath\(new URL\("..\/private-uicontext\/closed.js", import.meta.url\)\)/,
  )
  assert.match(source, /previewsEnabled: false/)
  assert.doesNotMatch(source, /worker\.js|assets:|DurableObject\(|RateLimit\(/)
  for (const path of ["/", "/assets/index.js", "/auth/requireSession"]) {
    const response = await closed.fetch(new Request(origin + path), env, ctx)
    assert.equal(response.status, 403)
    assert.equal(response.headers.get("cache-control"), "no-store")
    assert.equal(await response.text(), "")
  }
})
