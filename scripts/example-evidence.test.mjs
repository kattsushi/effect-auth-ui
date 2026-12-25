import assert from "node:assert/strict"
import test from "node:test"
import * as Effect from "effect/Effect"
import { inspectPreview } from "../infra/example-previews/evidence.mjs"

const parent = "effect-auth-ui-uicontext-main"
const input = {
  accountId: "account",
  workerId: "worker",
  appId: "app",
  audience: "aud",
  example: "uicontext",
  stage: "pr-7",
  label: "team",
}
const receipt = {
  host: "pr-7-effect-auth-ui-uicontext-main.team.workers.dev",
  workerId: "worker",
  previewId: "preview",
  namespaceId: "db",
}
const target = { type: "preview_worker", workerId: "worker" }
const app = { id: "app", type: "self_hosted", aud: "aud", destinations: [target] }
const preview = { workerName: parent, name: "pr-7", slug: "pr-7", id: "preview" }
const db = {
  id: "db",
  script: parent,
  class: "Sandbox",
  useSqlite: true,
  preview: { id: "preview" },
}
const other = { id: "parent-db", script: parent, class: "Sandbox", useSqlite: true }
const absent = { _tag: "PreviewNotFound", code: 10025 }

function inspect({
  worker = { id: "worker", name: parent },
  application = app,
  resource = preview,
  error,
  renamed,
  rows = [other, db],
  total = rows.length,
  totalPages,
  emptyAt,
  previous,
  config = input,
} = {}) {
  return Effect.runPromise(
    inspectPreview(config, previous, {
      getBetaWorker(request) {
        assert.deepEqual(request, { accountId: "account", workerId: "worker" })
        return Effect.succeed(worker)
      },
      getAccessApplicationForAccount(request) {
        assert.deepEqual(request, { accountId: "account", appId: "app" })
        return Effect.succeed(application)
      },
      getPreview(request) {
        if (request.previewId === emptyAt) return Effect.succeed(undefined)
        if (request.previewId === "preview" && previous && error)
          return renamed ? Effect.succeed(renamed) : Effect.fail(error)
        assert.deepEqual(request, { accountId: "account", workerId: "worker", previewId: "pr-7" })
        return error ? Effect.fail(error) : Effect.succeed(resource)
      },
      listNamespaces({ accountId, page }) {
        assert.equal(accountId, "account")
        const result = rows.slice(page - 1, page)
        return Effect.succeed({
          result,
          resultInfo: { page, count: result.length, totalCount: total, perPage: 1, totalPages },
        })
      },
    }),
  )
}

test("reads all pages and returns identity, never authorization or ownership", async () => {
  assert.deepEqual(await inspect(), { status: "present", ...receipt })
})

test("rejects wrong parents, applications, audiences and public overrides", async () => {
  for (const worker of [
    { id: "wrong", name: parent },
    { id: "worker", name: "wrong" },
  ])
    await assert.rejects(inspect({ worker }), /identity/)
  for (const patch of [
    { id: "wrong" },
    { aud: "wrong" },
    { type: "wrong" },
    { destinations: [] },
    { destinations: [target, target] },
    ...[
      { type: "worker" },
      { workerId: "wrong" },
      { overrides: [{ behavior: "public", pathPattern: "*" }] },
    ].map((x) => ({ destinations: [{ ...target, ...x }] })),
  ]) {
    await assert.rejects(inspect({ application: { ...app, ...patch } }), /destination/)
  }
})

test("rejects unrelated previews and ambiguous or non-SQLite storage", async () => {
  for (const key of ["name", "slug", "workerName", "id"])
    await assert.rejects(inspect({ resource: { ...preview, [key]: "" } }), /identity/)
  for (const rows of [
    [other],
    [db, db],
    [db, { ...db, id: "second" }],
    ...[
      { script: "other" },
      { class: "Other" },
      { useSqlite: false },
      { dispatchNamespace: "other" },
      { preview: { id: "other" } },
      { id: null },
    ].map((x) => [{ ...db, ...x }]),
  ])
    await assert.rejects(inspect({ rows }), /namespace/)
})

test("only an explicit missing preview with a matching prior receipt and complete inventory can confirm removal", async () => {
  assert.deepEqual(await inspect({ previous: receipt, error: absent, rows: [other] }), {
    status: "removed",
  })
  assert.deepEqual(await inspect({ error: absent, rows: [] }), { status: "not-found" })
  for (const error of [
    { _tag: "WorkerNotFound", code: 10007 },
    { _tag: "PreviewNotFound", code: 404 },
    { _tag: "Other", code: 10025 },
  ])
    await assert.rejects(inspect({ error, previous: receipt }))
  for (const key of Object.keys(receipt))
    await assert.rejects(inspect({ previous: { ...receipt, [key]: "wrong" } }), /identity/)
  for (const rows of [[db], [{ ...db, id: "other" }], [{ ...other, id: "db" }], [{}]])
    await assert.rejects(inspect({ previous: receipt, error: absent, rows }), /namespace/)
  await assert.rejects(
    inspect({ previous: receipt, error: absent, rows: [other], total: 2 }),
    /namespace/,
  )
})

test("a renamed preview still present by immutable ID is not removed", async () => {
  await assert.rejects(
    inspect({ error: absent, previous: receipt, rows: [], renamed: { ...preview, name: "other" } }),
    /identity/,
  )
})

test("contradictory page counts cannot prove removal", async () => {
  await assert.rejects(
    inspect({ previous: receipt, error: absent, rows: [other, db], total: 1, totalPages: 2 }),
    /namespace/,
  )
})

test("rejects stale namespace metadata and competing stage identities", async () => {
  for (const key of ["name", "slug"]) {
    await assert.rejects(
      inspect({ rows: [{ ...db, preview: { id: "preview", [key]: "pr-6" } }] }),
      /namespace/,
    )
    const rival = { ...db, id: "db2", preview: { id: "another", [key]: "pr-7" } }
    await assert.rejects(inspect({ rows: [db, rival] }), /namespace/)
    await assert.rejects(inspect({ previous: receipt, error: absent, rows: [rival] }), /namespace/)
  }
})

test("empty successful responses never establish absence by name or ID", async () => {
  for (const emptyAt of ["pr-7", "preview"])
    await assert.rejects(
      inspect({ previous: receipt, error: absent, rows: [], emptyAt }),
      /identity/,
    )
})
