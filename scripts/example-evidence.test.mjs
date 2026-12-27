import { fromApiToken } from "@distilled.cloud/cloudflare/Credentials"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Redacted from "effect/Redacted"
import { inspectEmailPolicy } from "../infra/example-previews/email-policy.mjs"
import assert from "node:assert/strict"
import test from "node:test"
import * as Effect from "effect/Effect"
import { inspectPreview, inspectPublicUiContext } from "../infra/example-previews/evidence.mjs"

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
  read = inspectPreview,
} = {}) {
  return Effect.runPromise(
    read(config, previous, {
      getBetaWorker(request) {
        assert.deepEqual(request, { accountId: "account", workerId: "worker" })
        return Effect.succeed(worker)
      },
      getAccessApplicationForAccount(request) {
        assert.equal(read, inspectPreview)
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

const publicInput = {
  accountId: "account",
  workerId: "worker",
  example: "uicontext",
  stage: "pr-7",
  label: "team",
}
const inspectPublic = (options) =>
  inspect({ read: inspectPublicUiContext, config: publicInput, ...options })

test("public UiContext discovers and rechecks SQLite identity without Access", async () => {
  assert.deepEqual(await inspectPublic({ error: absent }), { status: "not-found" })
  assert.deepEqual(await inspectPublic(), { status: "present", ...receipt })
  assert.deepEqual(await inspectPublic({ previous: receipt }), { status: "present", ...receipt })
  assert.deepEqual(await inspectPublic({ previous: receipt, error: absent, rows: [other] }), {
    status: "removed",
  })
  await assert.rejects(inspect({ config: publicInput }), /target identity/)
})

test("public evidence rejects other targets, changed identities and uncertain removal", async () => {
  await assert.rejects(
    inspectPublic({ config: { ...publicInput, example: "effectcn" } }),
    /target identity/,
  )
  await assert.rejects(
    inspectPublic({ worker: { id: "worker", name: "other" } }),
    /worker identity/,
  )
  for (const key of Object.keys(receipt))
    await assert.rejects(inspectPublic({ previous: { ...receipt, [key]: "wrong" } }), /identity/)
  await assert.rejects(inspectPublic({ error: { ...absent, code: 404 } }))
  await assert.rejects(
    inspectPublic({ previous: receipt, error: absent, renamed: preview }),
    /preview identity/,
  )
  await assert.rejects(inspectPublic({ previous: receipt, error: absent }), /namespace removal/)
})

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

const emails = ["one@example.invalid", "two@example.invalid"]
const config = { ...input, policyId: "policy", emails }
const include = emails.map((email) => ({ email: { email } })).reverse()
const policy = { id: "policy", decision: "allow", include, require: [], exclude: [] }
const info = { page: 1, per_page: 100, count: 1, total_pages: 1, total_count: 1 }
const destination = { type: "preview_worker", worker_id: "worker" }
const worker = {
  id: "worker",
  name: parent,
  created_on: "2026-01-01T00:00:00Z",
  updated_on: "2026-01-01T00:00:00Z",
  logpush: false,
  observability: {},
  references: {
    dispatch_namespace_outbounds: [],
    domains: [],
    durable_objects: [],
    queues: [],
    workers: [],
  },
  subdomain: {},
  tags: [],
  tail_consumers: [],
}

function preflight({
  expected = config,
  application = {},
  listed = [policy],
  paging = info,
  detail = policy,
  parentWorker = worker,
  requests = [],
  failure = false,
  split,
} = {}) {
  const replies = [
    { result: parentWorker },
    {
      result: {
        ...app,
        domain: "preview.invalid",
        destinations: [destination],
        policies: [{ id: "policy" }],
        ...application,
      },
    },
    { result: listed, result_info: paging },
    { result: detail },
  ]
  const client = HttpClient.make((request, url) => {
    requests.push(`${request.method} ${url.pathname}${url.search}`)
    const body = failure
      ? { success: false, errors: [{ code: 1000, message: emails[0] }] }
      : { success: true, errors: [], ...replies.shift() }
    const response = HttpClientResponse.fromWeb(request, Response.json(body))
    if (requests.length !== split) return Effect.succeed(response)
    const bypass = { ...policy, decision: "bypass" }
    const bad = { ...body, result: split === 3 ? [bypass] : bypass }
    let reads = 0
    return Effect.succeed(
      new Proxy(response, {
        get(target, key) {
          if (key === "text") return Effect.sync(() => JSON.stringify(reads++ ? bad : body))
          if (key === "json") return Effect.succeed(bad)
          return target[key]
        },
      }),
    )
  })
  return Effect.runPromise(
    inspectEmailPolicy(expected).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.provide(fromApiToken({ apiToken: Redacted.make("fixture") })),
    ),
  )
}

test("the pinned SDK resolves exactly one attached email policy via GET only", async () => {
  const requests = []
  assert.deepEqual(await preflight({ requests }), { status: "matched" })
  const base = "GET /client/v4/accounts/account"
  assert.deepEqual(requests, [
    `${base}/workers/workers/worker`,
    `${base}/access/apps/app`,
    `${base}/access/apps/app/policies?page=1&per_page=100`,
    `${base}/access/apps/app/policies/policy`,
  ])
})

const denied = (options) =>
  assert.rejects(preflight(options), { message: "Unverified email policy" })

test("rejects SDK list bypass despite raw Allow", () => denied({ split: 3 }))
test("rejects SDK detail bypass despite raw Allow", () => denied({ split: 4 }))

test("rejects ambiguous expectations before any request", async () => {
  for (const patch of [
    { policyId: "" },
    { policyId: "../other" },
    { stage: "main" },
    ...[
      null,
      [],
      [emails[0], emails[0]],
      ["*@example.invalid"],
      ["a..b@x.test"],
      ["A@x.test"],
      ["a@-x.test"],
      [" a@x.test"],
      new Array(1),
    ].map((emails) => ({ emails })),
  ]) {
    const requests = []
    await denied({ expected: { ...config, ...patch }, requests })
    assert.deepEqual(requests, [])
  }
})

test("rejects conflicting attachments, incomplete inventory and provider errors privately", async () => {
  for (const application of [
    { aud: "other" },
    { options_preflight_bypass: true },
    { destinations: [{ ...destination, worker_id: "other" }] },
    { policies: [] },
    { policies: [{ id: "other" }] },
    { policies: [policy, policy] },
    { policies: [{ ...policy, decision: "bypass" }] },
  ])
    await denied({ application })
  for (const patch of [
    { total_pages: 2 },
    { total_count: 2 },
    { count: 0 },
    { page: 2 },
    { per_page: 0 },
    { cursor: "more" },
  ])
    await denied({ paging: { ...info, ...patch } })
  await denied({ paging: null })
  await denied({ listed: [policy, policy] })
  await denied({ listed: [{ id: "policy" }] })
  await denied({ detail: { id: "policy" } })
  await denied({ detail: null })
  await denied({ parentWorker: { ...worker, name: "other" } })
  await denied({ failure: true })
})

test("both policy reads reject non-exact or mixed rules even before SDK field stripping", async () => {
  for (const patch of [
    { id: "other" },
    { decision: "bypass" },
    { decision: "non_identity" },
    { exclude: include },
    { require: include },
    { include: undefined },
    { include: [include[0]] },
    { include: [include[0], include[0]] },
    { include: [...include, { email: { email: "extra@example.invalid" } }] },
    ...[
      { everyone: {} },
      { cloudflare_account_member: {} },
      { group: { id: "group" } },
      { email_domain: { domain: "example.invalid" } },
      { ...include[1], everyone: {} },
      { ...include[1], unknown: {} },
      { email: { email: emails[0], wildcard: true } },
    ].map((rule) => ({ include: [include[0], rule] })),
  ]) {
    const bad = { ...policy, ...patch }
    await denied({ listed: [bad] })
    await denied({ detail: bad })
  }
})
