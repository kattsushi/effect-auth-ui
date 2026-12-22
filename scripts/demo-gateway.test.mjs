import assert from "node:assert/strict"
import test from "node:test"
import { gateway, siteverify } from "../infra/demo/gateway.ts"

const host = "demo.example.org"
const origin = `https://${host}`
const key = "a".repeat(64)
const challenge = { success: true, hostname: host, action: "register" }
const policy = { worker: { domain: host }, requireAccess: false }
const headers = {
  origin,
  "content-type": "application/json",
  "x-effect-auth-csrf": "1",
  "x-demo-turnstile": "token.test",
  "x-demo-key": "spoof",
  "cf-connecting-ip": "192.0.2.1",
  "x-forwarded-for": "192.0.2.2",
  cookie: "example=1",
}

async function run(path = "/auth/register", init = {}, options = {}) {
  const calls = []
  const request = new Request(origin + path, { method: "POST", headers, ...init })
  const response = await gateway(request, {
    host,
    policy,
    ipKey: async (ip) => {
      calls.push(ip)
      return key
    },
    edge: async (value) => {
      calls.push(value)
      return true
    },
    verify: async (token) => {
      calls.push(token)
      return challenge
    },
    forward: async (req) => {
      calls.push(req)
      return new Response("ok", { status: 201 })
    },
    ...options,
  })
  return { response, calls }
}

test("protected routes bind the challenge and forward exactly once with bounded bytes", async () => {
  const body = "é".repeat(8192)
  const { response, calls } = await run("/auth/register", {
    headers: { ...headers, "content-length": "1" },
    body,
  })
  assert.equal(response.status, 201)
  assert.equal(await response.text(), "ok")
  assert.deepEqual(calls.slice(0, -1), ["192.0.2.1", key, "token.test"])
  const req = calls.at(-1)
  assert.equal(await req.text(), body)
  assert.equal(req.url, origin + "/auth/register")
  assert.equal(req.method, "POST")
  assert.deepEqual(Object.fromEntries(req.headers), {
    origin,
    cookie: headers.cookie,
    "content-type": "application/json",
    "x-effect-auth-csrf": "1",
    "x-demo-key": key,
  })
  const loginOptions = {
    verify: async () => ({ ...challenge, action: "login" }),
    forward: async () => new Response(null, { status: 429 }),
  }
  const login = await run("/auth/passwordSignIn", {}, loginOptions)
  assert.equal(login.response.status, 429)
})

test("all reads and feature mutations pass the edge gate without a quota key", async () => {
  for (const path of [
    "/auth/getSession",
    "/auth/requireSession",
    "/auth/admin/page",
    "/auth/organizations/list",
    "/auth/signOut",
  ]) {
    const get = { method: "GET", headers: { "cf-connecting-ip": "::1" } }
    const init = path.endsWith("/requireSession") ? get : {}
    const { calls, response } = await run(path, init)
    assert.equal(response.status, 201)
    assert.deepEqual(calls.slice(0, -1), [init.method ? "::1" : "192.0.2.1", key])
    assert.equal(calls.at(-1).headers.has("x-demo-key"), false)
    assert.equal(calls.at(-1).headers.has("x-demo-turnstile"), false)
    const denied = await run(path, init, { edge: async () => false })
    assert.equal(denied.response.status, 429)
    assert.equal(denied.calls.length, 1)
  }
})

test("only exact public API paths and methods reach the backend", async () => {
  for (const path of [
    "/auth",
    "/auth/Register",
    "/auth/register/",
    "/auth//register",
    "/auth/%72egister",
    "/auth/register%2F",
    "/auth/_test/inbox",
    "/auth/private",
    "/auth/sign-in",
    "/src/backend",
  ]) {
    const { response, calls } = await run(path)
    assert.equal(response.status, 404, path)
    assert.deepEqual(calls, [])
  }
  for (const [path, method] of [
    ["register", "GET"],
    ["signOut", "PUT"],
    ["getSession", "GET"],
  ]) {
    const { response, calls } = await run(`/auth/${path}`, { method })
    assert.equal(response.status, 405)
    assert.deepEqual(calls, [])
  }
})

test("fail closed on preview, untrusted origin, missing IP and failed CSRF", async () => {
  for (const [init, options] of [
    [
      { headers: { ...headers, "cf-access-jwt-assertion": "fake" } },
      { policy: { ...policy, requireAccess: true } },
    ],
    [{}, { host: "other.example.org" }],
    [{}, { policy: { worker: { domain: "other.example.org" } } }],
    ...["origin", "cf-connecting-ip", "x-effect-auth-csrf"].map((name) => [
      { headers: { ...headers, [name]: "" } },
    ]),
  ]) {
    const { response, calls } = await run("/auth/register", init, options)
    assert.equal(response.status, 403)
    assert.deepEqual(calls, [])
  }
  const read = await run("/auth/requireSession", {
    method: "GET",
    headers: { ...headers, origin: "null" },
  })
  assert.equal(read.response.status, 403)
  assert.deepEqual(read.calls, [])
})

test("oversize streams stop before verification or forwarding despite a false length", async () => {
  for (const path of ["/auth/register", "/auth/signOut"]) {
    let cancelled = false
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16384))
        controller.enqueue(new Uint8Array(1))
      },
      cancel() {
        cancelled = true
      },
    })
    const { response, calls } = await run(path, {
      headers: { ...headers, "content-length": "1" },
      body,
      duplex: "half",
    })
    assert.equal(response.status, 413)
    assert.equal(cancelled, true)
    assert.deepEqual(calls, ["192.0.2.1", key])
  }
})

test("challenge failures never reserve or forward", async () => {
  for (const token of ["", "a,b", "a b", "a".repeat(2049)]) {
    const { response, calls } = await run("/auth/register", {
      headers: { ...headers, "x-demo-turnstile": token },
    })
    assert.equal(response.status, 403)
    assert.deepEqual(calls, ["192.0.2.1", key])
  }
  const failures = [{ success: false }, { hostname: "other.example.org" }, { action: "login" }]
  for (const result of failures) {
    const verify = async () => ({ ...challenge, ...result })
    const { response, calls } = await run("/auth/register", {}, { verify })
    assert.equal(response.status, 403)
    assert.deepEqual(calls, ["192.0.2.1", key])
  }
  const denied = await run("/auth/register", {}, { edge: async () => false })
  assert.equal(denied.response.status, 429)
  assert.deepEqual(denied.calls, ["192.0.2.1"])
  const unavailable = await run("/auth/register", {}, { verify: async () => Promise.reject() })
  assert.equal(unavailable.response.status, 503)
  assert.deepEqual(unavailable.calls, ["192.0.2.1", key])
})

test("Siteverify uses a timed HTTPS POST and validates the response without coercion", async () => {
  const result = await siteverify("fixture", "token", async (url, init) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify")
    assert.equal(init.method, "POST")
    assert.equal(init.redirect, "manual")
    assert.ok(init.signal instanceof AbortSignal)
    assert.deepEqual(Object.fromEntries(init.body), { secret: "fixture", response: "token" })
    return Response.json({ ...challenge, "error-codes": [] })
  })
  assert.deepEqual(result, challenge)
  for (const response of [
    Response.redirect("https://other.invalid/", 302),
    Response.json(challenge, { status: 500 }),
    Response.json({ ...challenge, success: "true" }),
    Response.json({ success: true }),
    Response.json({ ...challenge, action: 1 }),
    new Response("invalid"),
  ]) {
    await assert.rejects(siteverify("fixture", "token", async () => response))
  }
  const reject = async () => Response.json({ success: false })
  const failure = await siteverify("fixture", "token", reject)
  assert.equal(failure.success, false)
})
