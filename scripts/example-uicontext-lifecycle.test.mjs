import assert from "node:assert/strict"
import test from "node:test"
import * as Effect from "effect/Effect"
import { closeUiContext, prepareUiContext } from "../infra/example-previews/uicontext-lifecycle.mjs"

const review = {
  repository: "team/project",
  accountId: "account",
  pr: 7,
  head: "a".repeat(40),
  artifactSha256: "b".repeat(64),
  workerId: "parent-id",
  label: "team",
  appId: "app",
  audience: "aud",
}
const reports = [
  { example: "effectcn", deploy: false, hash: "other" },
  { example: "uicontext", deploy: true, hash: "selected" },
]
const parent = "effect-auth-ui-uicontext-main"
const receipt = {
  ...review,
  example: "uicontext",
  stage: "pr-7",
  hash: "selected",
  host: `pr-7-${parent}.team.workers.dev`,
  previewId: "owned",
  namespaceId: "sqlite",
}
const db = {
  id: "sqlite",
  script: parent,
  class: "Sandbox",
  useSqlite: true,
  preview: { id: "owned", name: "pr-7" },
}

const workerRead = ["worker", { accountId: "account", workerId: "parent-id" }]
const targetReads = [workerRead, ["access", { accountId: "account", appId: "app" }]]
const creationChecks = ["read", "policy", ...targetReads, "pr-7"]

function fixture({
  present = true,
  workerName = parent,
  destinationId = review.workerId,
  rows = [db],
  isolated = true,
  after = "removed",
  saved = receipt,
  replacement,
} = {}) {
  const events = []
  const api = {
    getBetaWorker(query) {
      events.push(["worker", query])
      return Effect.succeed({ id: "parent-id", name: workerName })
    },
    getAccessApplicationForAccount(query) {
      events.push(["access", query])
      return Effect.succeed({
        id: "app",
        aud: "aud",
        type: "self_hosted",
        destinations: [{ type: "preview_worker", workerId: destinationId }],
      })
    },
    getPreview({ previewId }) {
      events.push(previewId)
      return present
        ? Effect.succeed({ workerName: parent, id: "owned", name: "pr-7", slug: "pr-7" })
        : Effect.fail({ _tag: "PreviewNotFound", code: 10025 })
    },
    listNamespaces() {
      events.push("inventory")
      return Effect.succeed({
        result: rows,
        resultInfo: { page: 1, perPage: 100, totalCount: rows.length, count: rows.length },
      })
    },
  }
  const driver = {
    api,
    isCurrent: (item) => Object.keys(saved).every((key) => item[key] === saved[key]),
    isolated: () => isolated,
    removeById(item) {
      events.push("remove")
      assert.deepEqual(item, receipt)
      assert.ok(Object.isFrozen(item))
      if (after === "timeout") throw new Error("timeout")
      present = after === "present"
      if (after === "removed") rows = []
      if (replacement) saved = replacement
    },
    clearIfCurrent(item) {
      events.push("clear")
      assert.deepEqual(item, receipt)
      assert.ok(Object.isFrozen(item))
      const matched = driver.isCurrent(item)
      if (matched) saved = undefined
      return matched
    },
  }
  return { driver, events, stored: () => saved }
}

const { previewId, namespaceId, ...identity } = receipt
const verified = { verified: true, exactEmails: true }

function creation({
  present = false,
  proof = verified,
  initial,
  fail,
  change = {},
  workerName,
  destinationId,
} = {}) {
  const { driver, events } = fixture({ present, workerName, destinationId })
  let stored = initial
  const run = (config = review, plan = reports) =>
    prepareUiContext(config, plan, {
      api: driver.api,
      isLocked: () => fail !== "lock",
      read(target) {
        events.push("read")
        assert.deepEqual(target, identity)
        return stored
      },
      isCurrent(item) {
        events.push("current")
        return fail !== "stale" && Object.keys(item).every((key) => item[key] === stored[key])
      },
      protection(target) {
        events.push("policy")
        assert.deepEqual(target, identity)
        return proof
      },
      insertIfAbsent(intent) {
        events.push("insert")
        if (fail === "insert") return false
        assert.equal(stored, undefined)
        assert.deepEqual(intent.identity, identity)
        assert.ok(Object.isFrozen(intent) && Object.isFrozen(intent.identity))
        assert.match(intent.operationId, /^[a-f0-9-]{36}$/)
        stored = intent
        if (fail === "intent ack") throw new Error(fail)
        return true
      },
      createOnly(intent) {
        events.push("create")
        assert.equal(stored, intent)
        if (fail === "create ack") throw new Error(fail)
        return { operationId: intent.operationId, receipt, ...change }
      },
      confirmIfCurrent(intent, owned) {
        events.push("confirm")
        assert.equal(stored, intent)
        assert.deepEqual(owned, receipt)
        assert.ok(Object.isFrozen(owned))
        if (fail === "confirm") {
          stored = { ...intent, operationId: "replacement" }
          return false
        }
        stored = owned
        if (fail === "confirm ack") throw new Error(fail)
        return true
      },
    })
  return { run, events, stored: () => stored }
}

test("persists before creating; recovers the exact confirmed receipt for close", async () => {
  for (const fail of [undefined, "confirm ack"]) {
    const f = creation({ fail })
    if (fail) await assert.rejects(f.run(), /confirm ack/)
    else assert.deepEqual(await f.run(), receipt)
    const expected = [...creationChecks, "insert", "create", "confirm"]
    assert.deepEqual(f.events, expected)
    assert.deepEqual(f.stored(), receipt)
    const recovered = await f.run()
    assert.deepEqual(recovered, receipt)
    assert.ok(Object.isFrozen(recovered))
    assert.deepEqual(f.events.slice(expected.length), ["read", "current"])
    const close = fixture({ saved: recovered })
    assert.equal(await closeUiContext(review, reports, recovered, close.driver), "removed")
    assert.equal(close.stored(), undefined)
  }
})

test("refuses unlocked, unprotected, occupied and competing creation", async () => {
  for (const [options, expected] of [
    [{ fail: "lock" }, []],
    [{ proof: { verified: true } }, ["read", "policy"]],
    [{ proof: { verified: false, exactEmails: true } }, ["read", "policy"]],
    [{ proof: { verified: true, exactEmails: "yes" } }, ["read", "policy"]],
    [{ present: true }, [...creationChecks, "inventory"]],
    [{ fail: "insert" }, [...creationChecks, "insert"]],
  ]) {
    const f = creation(options)
    await assert.rejects(f.run())
    assert.deepEqual(f.events, expected)
    assert.equal(f.stored(), undefined)
  }
  const f = creation()
  await assert.rejects(f.run({ ...review, pr: 0 }))
  await assert.rejects(f.run(review, [{ ...reports[0], deploy: true }, reports[1]]))
  assert.deepEqual(f.events, [])
})

test("rejects mismatched parent or Access destination before reserving a slot", async () => {
  for (const [options, error, reads] of [
    [{ workerName: "other" }, /Unverified worker identity/, [workerRead]],
    [{ destinationId: "other" }, /Unverified Access destination/, targetReads],
  ]) {
    const f = creation(options)
    await assert.rejects(f.run(), error)
    assert.deepEqual(f.events, ["read", "policy", ...reads])
    assert.equal(f.stored(), undefined)
  }
})

test("blocks stale or conflicting confirmed state without discovery", async () => {
  for (const initial of [
    receipt,
    null,
    { ...receipt, hash: "other" },
    { ...receipt, previewId: namespaceId },
  ]) {
    const f = creation({ initial, fail: initial === receipt ? "stale" : undefined })
    await assert.rejects(f.run())
    assert.deepEqual(f.events, initial === receipt ? ["read", "current"] : ["read"])
    assert.equal(f.stored(), initial)
  }
})

test("pending or replaced intent blocks every restart, even with an absent name", async () => {
  const ids = new Set()
  for (const options of [
    { fail: "intent ack" },
    { fail: "create ack" },
    { fail: "confirm" },
    { change: { operationId: "other" } },
    { change: { ambiguous: true } },
    ...[
      { head: "c".repeat(40) },
      { workerId: "other" },
      { previewId: "pr-7" },
      { namespaceId: previewId },
      { namespaceId: "" },
    ].map((change) => ({ change: { receipt: { ...receipt, ...change } } })),
  ]) {
    const f = creation(options)
    await assert.rejects(f.run())
    const pending = f.stored()
    assert.deepEqual(pending.identity, identity)
    assert.ok(!ids.has(pending.operationId))
    ids.add(pending.operationId)
    assert.deepEqual(f.events, [
      ...creationChecks,
      "insert",
      ...(options.fail === "intent ack" ? [] : ["create"]),
      ...(options.fail === "confirm" ? ["confirm"] : []),
    ])
    if (options.fail === "confirm") assert.equal(pending.operationId, "replacement")
    const restart = creation({ initial: pending })
    await assert.rejects(restart.run())
    assert.deepEqual(restart.events, ["read"])
    assert.equal(restart.stored(), pending)
  }
})

test("rejects unbound or unsupported ownership before any provider call", async () => {
  for (const change of [
    { repository: "team/fork" },
    { accountId: "pilot" },
    { pr: 8 },
    { head: "c".repeat(40) },
    { artifactSha256: "d".repeat(64) },
    { hash: "other" },
    { workerId: "pilot" },
    { example: "effectcn" },
    { stage: "pr-8" },
    { host: "pilot" },
    { previewId: "pr-7" },
    { previewId: "parent-id" },
    { namespaceId: " " },
    { extra: true },
  ]) {
    const saved = { ...receipt, ...change }
    const f = fixture({ saved })
    await assert.rejects(closeUiContext(review, reports, saved, f.driver))
    assert.deepEqual(f.events, [])
    assert.equal(f.stored(), saved)
  }
  for (const [config, plan] of [
    [{ ...review, pr: "7" }, reports],
    [review, []],
    [review, [reports[0], { ...reports[1], deploy: false }]],
    [review, [{ ...reports[0], deploy: true }, reports[1]]],
  ]) {
    const f = fixture()
    await assert.rejects(closeUiContext(config, plan, receipt, f.driver))
    assert.deepEqual(f.events, [])
    assert.equal(f.stored(), receipt)
  }
})

test("never deletes on mismatched live identity, shared storage or ambiguous isolation", async () => {
  for (const options of [
    { rows: [{ ...db, id: "pilot" }] },
    { rows: [{ ...db, preview: { id: "another-pr" } }] },
    { rows: [db, { ...db, id: "shared" }] },
    { saved: { ...receipt, previewId: "stale" } },
    { isolated: false },
    { isolated: "yes" },
    { present: false },
  ]) {
    const f = fixture(options)
    await assert.rejects(closeUiContext(review, reports, receipt, f.driver))
    assert.ok(!f.events.includes("remove") && !f.events.includes("clear"))
    assert.equal(f.stored(), options.saved ?? receipt)
  }
})

test("retains evidence on failure, residual resources or concurrent replacement", async () => {
  for (const options of [
    { after: "timeout" },
    { after: "present" },
    { after: "orphan" },
    { replacement: { ...receipt, previewId: "replacement" } },
  ]) {
    const f = fixture(options)
    await assert.rejects(closeUiContext(review, reports, receipt, f.driver))
    assert.equal(f.stored(), options.replacement ?? receipt)
    assert.equal(f.events.includes("clear"), !!options.replacement)
  }
})

test("clears only after verified removal; retry after a lost acknowledgement skips deletion", async () => {
  for (const present of [true, false]) {
    const f = fixture(present ? {} : { present, rows: [] })
    assert.equal(await closeUiContext(review, reports, receipt, f.driver), "removed")
    assert.deepEqual(f.events, [
      ...(present ? [...targetReads, "pr-7", "inventory", "remove"] : []),
      ...targetReads,
      "pr-7",
      "owned",
      "inventory",
      "clear",
    ])
    assert.equal(f.stored(), undefined)
  }
})
