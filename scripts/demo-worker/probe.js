import worker, { Sandbox } from "demo-entry"
export { Sandbox }
// This fixture exists only in the workerd test bundle. No live network or account.
export class Fixture {
  constructor(ctx) {
    this.storage = ctx.storage
  }
  async fetch(request) {
    if (request.method === "POST") await this.storage.put("session", await request.text())
    return new Response(await this.storage.get("session"))
  }
}
const check = (ok, label) => {
  if (!ok) throw Error(label)
}
export default {
  async test(_, bindings) {
    const { DB, HOST, PHASE } = bindings
    const origin = `https://${HOST}`
    const vault = bindings.TEST.getByName("fixture")
    const env = {
      ...bindings,
      DB: {
        getByName(name) {
          if (bindings.STAGE === "pr-43") check(name === "example-uicontext-pr-43", "PR store")
          return DB.getByName(name)
        },
      },
      IP_SALT: crypto.randomUUID(),
      SITE_KEY: "offline",
      THROTTLE: { limit: async () => ({ success: true }) },
      ASSETS: { fetch: async () => new Response('<html lang="en"><head></head></html>') },
    }
    let cookie = ""
    const call = async (path, payload, token, options = {}) => {
      const post = payload !== undefined
      const request = new Request(origin + path, {
        method: post ? "POST" : "GET",
        headers: {
          origin,
          "cf-connecting-ip": "192.0.2.1",
          "x-effect-auth-csrf": "1",
          "content-type": "application/json",
          cookie,
          ...(token ? { "x-demo-turnstile": token } : {}),
        },
        body: post
          ? JSON.stringify(path.split("/").length === 3 ? { payload } : payload)
          : undefined,
      })
      return worker.fetch(request, { ...env, ...options })
    }
    const status = async (promise, expected, label) => {
      const res = await promise
      check(res.status === expected, `${label} expected ${expected}, got ${res.status}`)
      return res
    }
    if (PHASE === "expired") {
      cookie = await (await vault.fetch(origin)).text()
      check(cookie, "stored fixture")
      const later = Date.now() + 8 * 86400000
      Date.now = () => later
      await status(call("/auth/requireSession"), 400, "expired session")
      const next = await status(
        call(
          "/auth/register",
          {
            requestId: crypto.randomUUID(),
            email: "demo@example.test",
            newPassword: crypto.randomUUID(),
            registration: { displayName: "New" },
          },
          "register",
          challenge,
        ),
        200,
        "reset registration",
      )
      check((await next.json()).value._tag === "RegistrationAccepted", "new dataset")
      return
    }
    if (PHASE === "register") {
      if (bindings.STAGE === "pr-43") {
        await status(call("/"), 200, "anonymous page")
        await status(call("/assets/index.js"), 200, "anonymous asset")
        await status(call("/auth/requireSession"), 400, "anonymous session")
        const alternate = `deploy-${HOST}`
        for (const path of ["/", "/assets/index.js", "/auth/requireSession"]) {
          for (const url of [`http://${HOST}`, `https://${alternate}`, `${origin}:8443`])
            await status(worker.fetch(new Request(url + path), env), 403, url)
          for (const STAGE of ["main", "pr-0", "pr-043"])
            await status(call(path, undefined, undefined, { STAGE }), 403, STAGE)
          for (const host of [
            alternate,
            HOST.replace("uicontext", "effectcn"),
            "demo.example.test",
          ])
            await status(
              worker.fetch(new Request(`https://${host}${path}`), { ...env, HOST: host }),
              403,
              host,
            )
        }
        await status(
          worker.fetch(
            new Request(`${origin}/auth/getSession`, {
              method: "POST",
              headers: { origin, "cf-connecting-ip": "192.0.2.1" },
            }),
            env,
          ),
          403,
          "missing CSRF",
        )
        await status(call("/auth/register", {}, "register_other", challenge), 403, "wrong host")
      }
      await status(call("/auth/_test/inbox"), 404, "no inbox")
      await status(
        call("/auth/sign-in", undefined, undefined, { STAGE: "pr-42" }),
        403,
        "private preview",
      )
      await status(call("/auth/register", {}), 403, "no challenge")
      await status(call("/auth/register", {}, "register"), 503, "no Siteverify binding")
      await status(call("/auth/getSession", {}), 200, "restore anonymous session")
      await status(
        call("/assets/index.js", undefined, undefined, { STAGE: "pr-42" }),
        403,
        "private assets",
      )
      await status(
        call("/auth/requireSession", undefined, undefined, { STAGE: "pr-42" }),
        403,
        "private API",
      )
      await status(
        call("/auth/getSession", {}, undefined, {
          THROTTLE: { limit: async () => ({ success: false }) },
        }),
        429,
        "edge quota",
      )
      await status(call("/src/backend/api.ts"), 404, "private source")
      const page = await status(call("/auth/sign-up"), 200, "document")
      check((await page.text()).includes("demo-challenge.js"), "challenge transport")
      const email = "demo@example.test",
        password = crypto.randomUUID()
      const input = {
        requestId: crypto.randomUUID(),
        email,
        newPassword: password,
        registration: { displayName: "Demo" },
      }
      const wrong = await status(
        call("/auth/register", input, "login", challenge),
        403,
        "wrong action",
      )
      check(!wrong.headers.has("set-cookie"), "denied cookie")
      cookie = "__Host-eau-challenge=register"
      const registered = await status(
        call("/auth/register", input, undefined, challenge),
        200,
        "register",
      )
      check(
        registered.headers.getSetCookie().length === 1 &&
          registered.headers.get("set-cookie").startsWith("__Host-eau-challenge=;") &&
          (await registered.json()).value._tag === "RegistrationAccepted",
        "explicit login",
      )
      cookie = ""
      const burst = await Promise.all(
        Array.from({ length: 4 }, () => call("/auth/register", {}, "register", challenge)),
      )
      check(
        burst.filter((r) => r.status === 429).length === 2 &&
          burst.filter((r) => r.status === 400).length === 2,
        "atomic reservation",
      )
      const login = await status(
        call("/auth/passwordSignIn", { email, password }, "login", challenge),
        200,
        "login",
      )
      check((await login.json()).value._tag === "Authenticated", "authenticated")
      cookie = login.headers
        .getSetCookie()
        .map((v) => v.split(";")[0])
        .join("; ")
      check(cookie, "session")
      await vault.fetch(origin, { method: "POST", body: cookie })
      await status(call("/auth/requireSession"), 200, "session")
      await status(call("/auth/admin/search", { query: "demo" }), 403, "no admin bootstrap")
      await status(
        call("/auth/organizations/create", { name: "Demo", slug: "demo" }),
        200,
        "create organization",
      )
      await status(
        call("/auth/requireSession", undefined, undefined, {
          DB: { getByName: () => DB.getByName("isolated") },
        }),
        400,
        "isolated store",
      )
    } else {
      cookie = await (await vault.fetch(origin)).text()
      check(cookie, "stored fixture")
      await status(call("/auth/requireSession"), 200, "restart session")
      const list = await status(call("/auth/organizations/list", {}), 200, "list")
      check((await list.text()).includes("Demo"), "membership survives restart")
      if (PHASE === "before-expiry") return
      await status(call("/auth/signOut", {}), 200, "logout")
      await status(call("/auth/requireSession"), 400, "revocation")
    }
  },
}
const challenge = { TURNSTILE_SECRET: "fixture" }
