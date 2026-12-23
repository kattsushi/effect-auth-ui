import { Sandbox as UiContextSandbox } from "../workers/uicontext.ts"

// Reserve once before either operation. A failed attempt needs a fresh pilot.
export class Sandbox extends UiContextSandbox {
  #sql
  constructor(ctx, env) {
    super(ctx, env)
    this.#sql = ctx.storage.sql
  }
  async fetch(request) {
    if (new URL(request.url).pathname !== "/claim") return super.fetch(request)
    this.#sql.exec("CREATE TABLE IF NOT EXISTS pilot_run (id INTEGER PRIMARY KEY)")
    const claim = this.#sql.exec("INSERT OR IGNORE INTO pilot_run VALUES (1)")
    return new Response(null, { status: claim.rowsWritten === 1 ? 201 : 409 })
  }
}

// No HTTP entry point. Exercise the private SQLite binding, not the public gateway.
export default {
  async scheduled(event, env) {
    event.noRetry()
    const at = Date.parse(env.AT)
    const age = Date.now() - at
    // Cron can fire at any second of the selected UTC minute.
    const offset = event.scheduledTime - at
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= 60000 || age < 0 || age > 120000)
      return
    const origin = "https://pilot.example.test"
    if (env.HOST !== "pilot.example.test") throw Error("Invalid pilot origin")
    const db = env.DB.getByName("private-uicontext-pilot")
    const claim = await db.fetch(origin + "/claim", { method: "POST" })
    if (claim.status === 409) return
    if (claim.status !== 201) throw Error("Pilot claim failed")
    const post = async (action, payload, expected) => {
      const result = await db.fetch(
        new Request(origin + "/auth/" + action, {
          method: "POST",
          headers: {
            origin,
            "content-type": "application/json",
            "x-effect-auth-csrf": "1",
            "x-demo-key": "0".repeat(64),
          },
          body: JSON.stringify({ payload }),
        }),
      )
      if (result.status !== 200 || (await result.json()).value?._tag !== expected)
        throw Error("Pilot failed: " + action)
      console.log("pilot:" + action + ":ok")
    }
    const email = "pilot@example.test"
    const password = crypto.randomUUID()
    await post(
      "register",
      {
        requestId: crypto.randomUUID(),
        email,
        newPassword: password,
        registration: { displayName: "Pilot" },
      },
      "RegistrationAccepted",
    )
    await post("passwordSignIn", { email, password }, "Authenticated")
  },
}
