import assert from "node:assert/strict"
import worker, { Sandbox } from "demo-entry"
export { Fixture } from "./probe.js"
export { Sandbox }

export default {
  async test(_, bindings) {
    const env = {
      ...bindings,
      IP_SALT: crypto.randomUUID(),
      TURNSTILE_SECRET: "fixture",
      THROTTLE: { limit: async () => ({ success: true }) },
    }
    const a = "effectcn"
    const b = "uicontext"
    const origin = (app) => `https://${app}.example.test`
    const vault = bindings.TEST.getByName("fixture")
    const cookies = bindings.PHASE === "register" ? {} : await (await vault.fetch(origin(a))).json()
    const call = async (app, route, body, status = 200, options = {}) => {
      const action = { register: "register", passwordSignIn: "login" }[route]
      const request = new Request(`${origin(app)}/auth/${route}`, {
        method: body ? "POST" : "GET",
        headers: {
          origin: options.origin ?? origin(app),
          cookie: options.cookie ?? cookies[app] ?? "",
          "cf-connecting-ip": "192.0.2.1",
          "x-effect-auth-csrf": "1",
          "content-type": "application/json",
          ...(action && { "x-demo-turnstile": `${action}_${app}` }),
        },
        body: body && JSON.stringify(route.includes("/") ? body : { payload: body }),
      })
      const response = await worker.fetch(request, { ...env, ...options.env })
      assert.equal(response.status, status, `${app} ${route}: ${response.status}`)
      if (status !== 200) return
      if (route === "passwordSignIn") {
        cookies[app] = response.headers
          .getSetCookie()
          .map((c) => c.split(";")[0])
          .join("; ")
        assert.ok(cookies[app])
      }
      return response.json()
    }
    const email = "demo@example.test"
    const password = crypto.randomUUID()
    const register = (app, status) =>
      call(
        app,
        "register",
        {
          requestId: crypto.randomUUID(),
          email,
          newPassword: password,
          registration: { displayName: "Demo" },
        },
        status,
      )
    if (bindings.PHASE === "expired") {
      const later = Date.now() + 8 * 86400000
      Date.now = () => later
      for (const app of [a, b]) await call(app, "requireSession", undefined, 400)
      assert.equal((await register(b)).value._tag, "RegistrationAccepted")
      return
    }
    if (bindings.PHASE === "register") {
      await call("unknown", "getSession", {}, 403)
      await call(a, "getSession", {}, 403, { env: { EAU_DEMO_POLICY: "{}" } })
      await call(a, "getSession", {}, 403, { env: { STAGE: "pr-42" } })
      await call(b, "getSession", {}, 403, { origin: origin(a) })
      assert.equal((await register(a)).value._tag, "RegistrationAccepted")
      for (const app of [a, b]) {
        const login = await call(app, "passwordSignIn", { email, password })
        assert.equal(login.value._tag, "Authenticated")
      }
      await vault.fetch(origin(a), { method: "POST", body: JSON.stringify(cookies) })
      const { organizationId } = await call(a, "organizations/create", {
        name: "Demo",
        slug: "demo",
      })
      const { revision } = await call(a, "organizations/roleCatalog", { organizationId })
      const role = { id: "reader", actions: ["reports.read"], inherits: [] }
      const proposal = { organizationId, revision, change: { kind: "create", role } }
      const { confirmation } = await call(a, "organizations/previewRole", proposal)
      await call(a, "organizations/applyRole", { ...proposal, confirmation })
      await call(b, "organizations/invite", {
        organizationId,
        email: "guest@example.test",
        roles: [role.id],
      })
      await register(b, 429)
    }
    for (const app of [a, b]) {
      const foreign = cookies[app === a ? b : a]
      await call(app, "requireSession", undefined, 400, { cookie: foreign })
      await call(app, "requireSession", undefined, 400, {
        cookie: foreign.replace(/\.[\w-]{43}(?=;|$)/g, ""),
      })
      await call(app, "requireSession")
      const { organizations } = await call(app, "organizations/list", {})
      assert.equal(organizations[0].slug, "demo")
      const input = { organizationId: organizations[0].organizationId }
      const { roles } = await call(app, "organizations/roleCatalog", input)
      assert.deepEqual(roles.find((role) => role.id === "reader").actions, ["reports.read"])
      const { invitations } = await call(app, "organizations/invitations", input)
      assert.equal(invitations[0].email, "guest@example.test")
      assert.deepEqual(invitations[0].roles, ["reader"])
    }
    if (bindings.PHASE === "resume") {
      await call(a, "signOut", {})
      await call(a, "requireSession", undefined, 400)
      await call(b, "requireSession")
    }
  },
}
