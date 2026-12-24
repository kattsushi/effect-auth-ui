import assert from "node:assert/strict"
import test from "node:test"
import { runtime } from "../infra/workers/runtime.ts"
import { previewTargets, selectChanges, privatePreview } from "../infra/example-previews/index.mjs"

const apps = ["effectcn", "uicontext"]
const targets = previewTargets("pr-12", "sandbox")
const reports = apps.map((example) => ({ example, hash: "0123", deploy: true }))

test("one account label, canonical PR stages only; no main, arbitrary host or alias", () => {
  for (const stage of ["main", "private", "pr-0", "pr-01", "pr-1000000000000000", ["pr-1"]])
    assert.throws(() => previewTargets(stage, "sandbox"), /Invalid preview/)
  for (const label of ["", "-bad", "bad-", "x.y", "a/b", "a".repeat(64), undefined])
    assert.throws(() => previewTargets("pr-1", label), /Invalid preview/)
})

test("close inventory is independent of Nx and disjoint across variants and PRs", () => {
  assert.deepEqual(
    targets,
    apps.map((example) => ({
      example,
      stage: "pr-12",
      host: `pr-12-effect-auth-ui-${example}-main.sandbox.workers.dev`,
      storageKey: `example-${example}-pr-12`,
    })),
  )
  const all = [...targets, ...previewTargets("pr-999999999999999", "sandbox")]
  for (const field of ["host", "storageKey"])
    assert.equal(new Set(all.map((t) => t[field])).size, 4)
})

test("Nx reports select only changes, never supply destinations or executable inputs", () => {
  const first = { ...reports[0], deploy: false }
  assert.deepEqual(selectChanges(targets, [reports[1], first]), [{ ...targets[1], hash: "0123" }])
  assert.deepEqual(
    selectChanges(targets, reports),
    targets.map((t) => ({ ...t, hash: "0123" })),
  )
  for (const invalid of [
    [],
    [first],
    [first, first],
    [...reports, first],
    ...[
      { example: "other" },
      { deploy: "false" },
      { hash: 123 },
      { hash: "" },
      { host: "evil" },
    ].map((fields) => [{ ...first, ...fields }, reports[1]]),
  ])
    assert.throws(() => selectChanges(targets, invalid), /Invalid deployment-plan/)
})

const env = {
  HOST: "pr-12-effect-auth-ui-effectcn-main.sandbox.workers.dev",
  STAGE: "pr-12",
  ACCESS_AUD: "expected",
}
const access = { aud: "expected", getIdentity: async () => ({ email: "member@example.test" }) }
const request = (path, host = env.HOST) =>
  new Request(`https://${host}${path}`, {
    headers: {
      "cf-access-jwt-assertion": "spoof",
      "x-demo-key": "spoof",
      cookie: "CF_Authorization=external; session=app; __Host-eau-challenge=token",
    },
  })

test("every route stays closed on binding drift, spoofing or identity failure", async () => {
  let calls = 0
  const adapter = {
    fetch() {
      calls++
      return new Response()
    },
  }
  const gate = privatePreview("effectcn", "sandbox", adapter, {})
  for (const path of ["/", "/assets/app.js", "/demo-challenge.js", "/auth/requireSession"]) {
    for (const [bindings, identity, host] of [
      [env, undefined],
      [env, { ...access, aud: "other" }],
      [{ ...env, ACCESS_AUD: "" }, access],
      [env, { ...access, getIdentity: async () => ({}) }],
      [
        env,
        {
          ...access,
          getIdentity: async () => {
            throw Error("offline")
          },
        },
      ],
      [{ ...env, STAGE: "main" }, access],
      [{ ...env, STAGE: "pr-13" }, access],
      [{ ...env, HOST: targets[1].host }, access, targets[1].host],
      [env, access, "other.example.test"],
    ]) {
      const response = await gate.fetch(request(path, host), bindings, { access: identity })
      assert.equal(response.status, 403)
      assert.equal(response.headers.get("cache-control"), "no-store")
      assert.equal(await response.text(), "")
    }
  }
  assert.equal(calls, 0)
})

test("native identity dispatch preserves PR policy, scopes DB and strips Access credentials", async () => {
  for (const t of targets) {
    const names = []
    const DB = {
      getByName(name) {
        names.push(name)
      },
    }
    const assets = {}
    const adapter = {
      fetch(req, bindings) {
        assert.equal(bindings.STAGE, "pr-12")
        assert.equal(bindings.ASSETS, assets)
        assert.equal(req.headers.has("cf-access-jwt-assertion"), false)
        assert.equal(req.headers.has("x-demo-key"), false)
        assert.equal(req.headers.get("cookie"), "session=app; __Host-eau-challenge=token")
        assert.throws(() => bindings.DB.getByName("other"))
        bindings.DB.getByName(t.example)
        return new Response(null, { status: 429 })
      },
    }
    const gate = privatePreview(t.example, "sandbox", adapter, assets)
    const result = await gate.fetch(request("/", t.host), { ...env, HOST: t.host, DB }, { access })
    assert.equal(result.status, 429)
    assert.deepEqual(names, [t.storageKey])
  }
})

for (const target of targets) {
  const { worker } = runtime(target.example, () => {
    throw Error("unexpected database open")
  })
  const origin = `https://${target.host}`
  const events = []
  const assets = {
    async fetch(req) {
      events.push(new URL(req.url).pathname)
      return new Response("<html><head></head></html>")
    },
  }
  const gate = privatePreview(target.example, "sandbox", worker, assets)
  const bindings = {
    ...env,
    HOST: target.host,
    ASSETS: assets,
    SITE_KEY: "test",
    IP_SALT: "x".repeat(32),
    TURNSTILE_SECRET: "offline",
    THROTTLE: {
      async limit() {
        events.push("edge")
        return { success: true }
      },
    },
    DB: {
      getByName(name) {
        events.push(name)
        return {
          async fetch(req) {
            events.push(req)
            return new Response("ok", { status: 201 })
          },
        }
      },
    },
  }
  const post = (action, csrf = "1") =>
    new Request(origin + "/auth/" + action, {
      method: "POST",
      headers: {
        origin,
        "cf-connecting-ip": "192.0.2.1",
        "x-effect-auth-csrf": csrf,
        "cf-access-jwt-assertion": "spoof",
        "x-demo-key": "spoof",
        cookie: "CF_Authorization=secret; __Host-eau-challenge=token; session=app",
      },
      body: '{"accessVerified":true}',
    })

  test(`${target.example}: main still serves pages without Access`, async () => {
    const result = await worker.fetch(request("/", target.host), { ...bindings, STAGE: "main" })
    assert.equal(result.status, 200)
    assert.match(await result.text(), /demo-challenge\.js/)
    assert.deepEqual(events.splice(0), ["/index.html"])
  })

  test(`${target.example}: the sanitized request cannot be cloned or replayed`, async () => {
    let captured
    const recording = privatePreview(
      target.example,
      "sandbox",
      {
        async fetch(clean, scoped) {
          captured = clean
          const clone = await worker.fetch(clean.clone(), scoped)
          assert.equal(clone.status, 403)
          return worker.fetch(clean, scoped)
        },
      },
      assets,
    )
    const result = await recording.fetch(request("/", target.host), bindings, { access })
    assert.equal(result.status, 200)
    const replay = await worker.fetch(captured, bindings)
    assert.equal(replay.status, 403)
    assert.deepEqual(events.splice(0), ["/index.html"])
  })

  test(`${target.example}: only native Access opens pages, assets and API`, async () => {
    for (const path of ["/", "/assets/app.js", "/auth/requireSession"]) {
      const req = request(path, target.host)
      req.accessVerified = true
      const result = await worker.fetch(req, { ...bindings, accessVerified: true }, { access })
      assert.equal(result.status, 403)
      assert.equal(await result.text(), "")
      assert.equal(result.headers.get("cache-control"), "no-store")
    }
    assert.deepEqual(events, [])
    for (const path of ["/", "/assets/app.js"]) {
      const result = await gate.fetch(request(path, target.host), bindings, { access })
      assert.equal(result.status, 200)
    }
    assert.deepEqual(events.splice(0), ["/index.html", "/assets/app.js"])
  })

  test(`${target.example}: verified PR admission still needs CSRF, edge and matching challenge`, async (t) => {
    let action = "login"
    t.mock.method(globalThis, "fetch", async (url, init) => {
      events.push([url, init.body.get("response")])
      return Response.json({ success: true, hostname: target.host, action })
    })
    const challenge = ["https://challenges.cloudflare.com/turnstile/v0/siteverify", "token"]
    const denied = await gate.fetch(post("register", "0"), bindings, { access })
    assert.equal(denied.status, 403)
    assert.deepEqual(events, [])
    const wrong = await gate.fetch(post("register"), bindings, { access })
    assert.equal(wrong.status, 403)
    assert.deepEqual(events.splice(0), ["edge", challenge])
    for (const route of ["register", "passwordSignIn"]) {
      action = route === "register" ? "register" : "login"
      const response = await gate.fetch(post(route), bindings, { access })
      assert.equal(response.status, 201)
      assert.equal(await response.text(), "ok")
      assert.equal(response.headers.get("cache-control"), "no-store")
      const forwarded = events.pop()
      assert.deepEqual(events.splice(0), ["edge", challenge, target.storageKey])
      assert.match(forwarded.headers.get("x-demo-key"), /^[a-f0-9]{64}$/)
      assert.equal(forwarded.headers.get("cookie"), "session=app")
      assert.equal(forwarded.headers.has("cf-access-jwt-assertion"), false)
      assert.equal(forwarded.headers.has("x-demo-turnstile"), false)
    }
  })
}
