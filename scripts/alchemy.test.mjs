import assert from "node:assert/strict"
import test from "node:test"
import { destination } from "../alchemy.run.ts"

import { DatabaseSync } from "node:sqlite"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import { demoPlan } from "../infra/demo/config.ts"
import { admit, makeQuota } from "../infra/demo/policy.ts"

test("only main and prod have permanent Worker names", () => {
  assert.deepEqual(destination("main"), { name: "effect-auth-ui-main" })
  assert.deepEqual(destination("prod"), { name: "effect-auth-ui-prod" })
  for (const stage of ["", "master", "live", "pr-0", "pr-02", "pr-2/prod"])
    assert.throws(() => destination(stage), /Invalid stage/)
})

test("PRs are native previews of main, not separate named Workers", () => {
  assert.deepEqual(destination("pr-42"), { preview: { of: "effect-auth-ui-main", name: "pr-42" } })
})

function plan(settings, stage = "main", app = "effectcn") {
  const config = settings === undefined ? {} : { EAU_DEMO_POLICY: JSON.stringify(settings) }
  return Effect.runSync(
    demoPlan(stage, app).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(config)),
    ),
  )
}

test("demo configuration cannot provision resources or expose a PR via a main hostname", () => {
  const main = plan()
  assert.equal(main.deploy, false)
  assert.equal(main.plan, "free")
  assert.equal(main.mail, false)
  assert.equal(main.retentionDays, 7)
  assert.deepEqual(main.worker, {
    name: "effect-auth-ui-effectcn-main",
    workersDev: { enabled: true, previewsEnabled: false },
  })
  const custom = plan({ domain: "example.test", registrationsPerHour: 2 }, "main", "uicontext")
  assert.equal(custom.deploy, false)
  assert.equal(custom.registrationsPerHour, 2)
  assert.deepEqual(custom.worker, {
    name: "effect-auth-ui-uicontext-main",
    domain: "uicontext.example.test",
    workersDev: false,
  })
  const pr = plan({ domain: "example.test" }, "pr-42")
  assert.equal(pr.requireAccess, true)
  assert.equal(pr.deploy, false)
  assert.deepEqual(pr.worker, { preview: { of: main.worker.name, name: "pr-42" } })
  for (const settings of [
    { enabled: true },
    { deploy: true },
    { mail: true },
    { plan: "paid" },
    { domain: "https://example.test" },
    { domain: "*.test" },
    { domain: "bad..test" },
    { domain: "localhost" },
    { retentionDays: 0 },
    { registrationsPerHour: 1.5 },
    { dailyRegistrations: 501 },
    { dailyAttempts: 99 },
    { loginsPerMinute: -1 },
  ])
    assert.throws(() => plan(settings))
  for (const stage of ["prod", "pr-0", "pr-01", "branch"]) assert.throws(() => plan({}, stage))
})

const host = "effectcn.example.test"
const valid = { action: "register", hostname: host, success: true }
const request = {
  host,
  origin: `https://${host}`,
  method: "POST",
  action: "register",
  bytes: 120,
  ipKey: "a".repeat(64),
  edgeAllowed: true,
  accessVerified: false,
}
test("untrusted requests, unavailable checks and private previews fail before durable admission", async () => {
  const main = plan({ domain: "example.test" }),
    pr = plan({}, "pr-2")
  let verifications = 0,
    calls = 0
  const verify = async () => {
    verifications++
    return valid
  }
  const reserve = async () => {
    calls++
    return true
  }
  const run = (changes = {}, check = verify, policy = main) =>
    Effect.runPromise(admit(policy, host, { ...request, ...changes }, check, reserve))
  for (const [change, status] of [
    [{ host: "wrong.test" }, 403],
    [{ origin: "https://other.test" }, 403],
    [{ method: "GET" }, 405],
    [{ bytes: 16385 }, 413],
    [{ bytes: NaN }, 413],
    [{ action: "other" }, 403],
    [{ ipKey: "" }, 403],
    [{ edgeAllowed: false }, 429],
  ])
    assert.equal(await run(change), status)
  assert.equal(await run({}, verify, pr), 403)
  assert.equal(await run({}, verify, plan({ domain: "different.test" })), 403)
  assert.equal(verifications, 0)
  for (const change of [{ success: false }, { hostname: "other.test" }, { action: "login" }])
    assert.equal(await run({}, async () => ({ ...valid, ...change })), 403)
  assert.equal(
    await run({}, async () => {
      throw Error("offline")
    }),
    503,
  )
  assert.equal(calls, 0)
  assert.equal(await run(), 200)
  assert.equal(await run({ accessVerified: true }, verify, pr), 200)
  assert.equal(calls, 2)
  assert.equal(
    await run({ action: "login", bytes: 16384 }, async () => ({ ...valid, action: "login" })),
    200,
  )
  assert.equal(
    await Effect.runPromise(
      admit(main, host, request, verify, async () => {
        throw Error("storage")
      }),
    ),
    503,
  )
  assert.equal(await Effect.runPromise(admit(main, host, request, verify, async () => false)), 429)
})

function quota(t, settings = {}) {
  const db = new DatabaseSync(":memory:")
  t.after(() => db.close())
  return makeQuota(plan(settings), {
    sql: {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args)
        return { toArray: () => rows }
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN")
      try {
        const r = fn()
        db.exec("COMMIT")
        return r
      } catch (e) {
        db.exec("ROLLBACK")
        throw e
      }
    },
  })
}
test("fixed UTC windows are independent per identity and object; rejected attempts consume no slots", (t) => {
  const take = quota(t),
    other = quota(t)
  for (let i = 0; i < 3; i++) assert.equal(take("register", "a", 0), true)
  assert.equal(take("register", "a", 3599), false)
  assert.equal(other("register", "a", 1), true)
  assert.equal(take("register", "b", 1), true)
  assert.equal(take("register", "a", 3600), true)
  for (let i = 0; i < 5; i++) assert.equal(take("login", "a", 3601), true)
  assert.equal(take("login", "a", 3659), false)
  assert.equal(take("login", "a", 3660), true)
})
test("distributed traffic cannot exceed registration, combined or lifetime registration budgets", (t) => {
  const take = quota(t, { dailyRegistrations: 3, dailyAttempts: 4, maxAccounts: 4 })
  for (let i = 0; i < 3; i++) assert.equal(take("register", String(i), 0), true)
  assert.equal(take("register", "other", 0), false)
  assert.equal(take("login", "a", 0), true)
  assert.equal(take("login", "b", 0), false)
  assert.equal(take("register", "other", 86400), true)
  assert.equal(take("register", "last", 172800), false)
  assert.equal(take("login", "last", 172800), true)
})
