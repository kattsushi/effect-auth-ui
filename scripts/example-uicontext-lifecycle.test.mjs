import assert from "node:assert/strict"
import test from "node:test"
import * as Effect from "effect/Effect"
import { closeUiContext } from "../infra/example-previews/uicontext-lifecycle.mjs"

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

function fixture({
  present = true,
  rows = [db],
  isolated = true,
  after = "removed",
  saved = receipt,
  replacement,
} = {}) {
  const events = []
  const api = {
    getBetaWorker: () => Effect.succeed({ id: "parent-id", name: parent }),
    getAccessApplicationForAccount: () =>
      Effect.succeed({
        id: "app",
        aud: "aud",
        type: "self_hosted",
        destinations: [{ type: "preview_worker", workerId: "parent-id" }],
      }),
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
      const matched = saved === receipt
      if (matched) saved = undefined
      return matched
    },
  }
  return { driver, events, stored: () => saved }
}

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
      ...(present ? ["pr-7", "inventory", "remove"] : []),
      "pr-7",
      "owned",
      "inventory",
      "clear",
    ])
    assert.equal(f.stored(), undefined)
  }
})
