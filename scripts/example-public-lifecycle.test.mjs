import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fromApiToken } from "@distilled.cloud/cloudflare/Credentials"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { InMemoryService, makeHttpStateStore } from "alchemy/State"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { reconcilePublicUiContext } from "../infra/example-previews/public-lifecycle.mjs"

const parent = "effect-auth-ui-uicontext-main"
const worker = {
  id: "worker",
  name: parent,
  created_on: "2026-01-01",
  updated_on: "2026-01-01",
  logpush: false,
  observability: {},
  subdomain: {},
  tags: [],
  tail_consumers: [],
  references: {
    dispatch_namespace_outbounds: [],
    domains: [],
    durable_objects: [],
    queues: [],
    workers: [],
  },
}
const preview = { id: "immutable", name: "pr-1", slug: "pr-1", worker_name: parent }
const key = { stack: "EffectAuthUiUiContextOwnership", stage: "previews" }
const path = "/accounts/account/workers/workers/worker/previews"

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "ui-lifecycle-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, "index.html"), "fixture")
  const f = { events: [], reads: [], current: true, opens: 0 }
  const store = {
    id: "cloudflare-http",
    getOutput(request) {
      assert.deepEqual(request, key)
      return Effect.sync(() => structuredClone(f.read?.() ?? f.state))
    },
    setOutput({ value, ...request }) {
      assert.deepEqual(request, key)
      return Effect.sync(() => {
        f.state = structuredClone(value)
        f.events.push(value.at(-1)?.phase ?? "released")
      })
    },
  }
  const ok = (result, result_info) => Response.json({ success: true, result, result_info })
  const missing = (code) =>
    Response.json({ success: false, errors: [{ code, message: "missing" }] }, { status: 404 })
  const transport = async (url, { method, body, headers, redirect }) => {
    const p = url.pathname
    if (method !== "GET") f.events.push(`${method} ${p}${url.search}`)
    else f.reads.push(p.split("/").at(-1))
    if (method === "GET" && p.endsWith("/output")) return Response.json(f.state)
    if (method === "PUT" && f.lostAck) {
      f.auth = headers.authorization
      f.redirect = redirect
      f.state = await new Response(body).json()
      throw Error("lost ack")
    }
    if (f.response) {
      const response = f.response(p, ok, missing)
      if (response) return response
    }
    if (p.endsWith("/workers/worker")) return ok(worker)
    if (p.endsWith("/namespaces")) {
      const rows = f.db
        ? [
            {
              id: f.db,
              script: parent,
              class: "Sandbox",
              use_sqlite: true,
              preview: { id: preview.id },
            },
          ]
        : []
      return ok(rows, {
        page: 1,
        per_page: 100,
        count: rows.length,
        total_count: rows.length,
        total_pages: rows.length,
      })
    }
    if (method === "DELETE") {
      f.preview = undefined
      if (!f.linger) f.db = undefined
      return ok({})
    }
    if (method === "GET" && p.includes("/deployments/"))
      return f.latest ? ok(f.latest) : missing(10222)
    if (method === "GET") return f.preview ? ok(f.preview) : missing(10025)
    if (p === path) {
      f.body = JSON.parse(await new Response(body).text())
      if (f.timeout) return new Response(null, { status: 503 })
      f.preview = f.created ?? preview
      return ok(f.preview)
    }
    if (p.endsWith("assets-upload-session")) return ok({ jwt: "inert", buckets: [] })
    if (p.endsWith("/deployments")) {
      f.db = f.nextDb ?? "db"
      f.latest = {
        id: f.latest ? "second" : "first",
        migration_tag: "alchemy:v1",
      }
      return ok(f.latest)
    }
    throw new Error("Unexpected HTTP")
  }
  f.run = (overrides = {}, outputStore = store) =>
    Effect.runPromise(
      reconcilePublicUiContext(
        {
          accountId: "account",
          workerId: "worker",
          repository: "org/repo",
          label: "team",
          pr: 1,
          head: "a".repeat(40),
          action: "deploy",
          directory,
          siteKey: "key",
          throttleNamespaceId: 123,
          turnstileSecret: Redacted.make("fixture"),
          ipSalt: Redacted.make("s".repeat(32)),
          ...overrides,
        },
        {
          store: outputStore,
          openStore: Effect.suspend(() => {
            f.opens++
            return f.lostAck
              ? makeHttpStateStore({
                  id: "cloudflare-http",
                  url: "https://offline.invalid",
                  authToken: "inert",
                })
              : Effect.succeed(outputStore)
          }),
          approvedDigest:
            f.digest ??
            createHash("sha256").update(`${pending.head}:${release.previewId}`).digest("hex"),
          isCurrent: ({ action, pr }) =>
            Effect.sync(() => {
              f.events.push(`${action}:${pr}`)
              return f.current instanceof Array ? f.current.shift() : f.current
            }),
        },
      ).pipe(
        Effect.provide(NodeServices.layer),
        Effect.provide(
          fromApiToken({ apiToken: Redacted.make("inert"), apiBaseUrl: "https://offline.invalid" }),
        ),
        Effect.provide(FetchHttpClient.layer),
        Effect.provideService(FetchHttpClient.Fetch, transport),
      ),
    )
  return f
}

const release = { pr: 53, action: "release-empty", previewId: "immutable" }
const pending = {
  accountId: "account",
  workerId: "worker",
  repository: "org/repo",
  label: "team",
  pr: 53,
  head: "a".repeat(40),
  host: `pr-53-${parent}.team.workers.dev`,
  phase: "creating",
}
const other = { ...pending, pr: 2, host: `pr-2-${parent}.team.workers.dev` }
const deploying = { ...pending, phase: "deploying", previewId: release.previewId }

const confirm = {
  action: "confirm",
  repository: "kattsushi/effect-auth-ui",
  pr: 53,
  head: "81ad1500ecbe7403bd6c10ff02878de3f4c07303",
}
const reservation = { ...deploying, repository: confirm.repository, head: confirm.head }
const sibling = { ...other, repository: confirm.repository }
const ready = { ...reservation, phase: "ready", namespaceId: "db", deploymentId: "first" }
async function interrupted(t) {
  const f = await fixture(t)
  f.state = [reservation, sibling]
  f.db = "db"
  f.preview = { ...preview, name: "pr-53", slug: "pr-53" }
  f.latest = { id: "first", migration_tag: "alchemy:v1" }
  f.digest = createHash("sha256")
    .update(
      JSON.stringify([
        confirm.repository,
        53,
        confirm.head,
        ready.host,
        "worker",
        "immutable",
        "first",
        "db",
      ]),
    )
    .digest("hex")
  return f
}

test("confirm only the pinned pending deployment in place once, without provider mutations", async (t) => {
  const f = await interrupted(t)
  const requests = []
  f.response = (p) => {
    requests.push(p)
  }
  assert.deepEqual(await f.run(confirm), { status: "confirmed" })
  assert.deepEqual(requests.slice(-2), [
    `${path}/immutable/deployments/latest`,
    `${path}/immutable/deployments/first`,
  ])
  assert.deepEqual(f.state, [ready, sibling])
  assert.equal(f.opens, 1)
  assert.deepEqual(f.events, ["confirm:53", "confirm:53", "creating"])
  await assert.rejects(f.run(confirm))
  assert.deepEqual(f.state, [ready, sibling])
})

test("confirmation checks exact PR and freshness before opening state", async (t) => {
  for (const change of [
    { pr: 54 },
    { head: pending.head },
    { repository: pending.repository },
    {},
  ]) {
    const f = await interrupted(t)
    f.current = Object.keys(change).length > 0
    await assert.rejects(f.run({ ...confirm, ...change }))
    assert.equal(f.opens, 0)
    assert.deepEqual(f.events, f.current ? [] : ["confirm:53"])
    assert.deepEqual(f.state, [reservation, sibling])
  }
})

test("no adoption on row, provider, digest, freshness or ledger drift", async (t) => {
  for (const change of [
    ...[
      [],
      [ready],
      [reservation, reservation],
      ...[
        { phase: "creating", previewId: undefined },
        { previewId: "other" },
        { head: pending.head },
        { namespaceId: "db" },
        { deploymentId: "first" },
        { extra: true },
      ].map((fields) => [{ ...reservation, ...fields }]),
    ].map((state) => ({ state })),
    { db: undefined },
    { db: "changed" },
    { digest: "wrong" },
    { preview },
    { latest: { id: "changed", migration_tag: "alchemy:v1" } },
    { current: [true, false] },
    { read: () => [reservation] },
    ...[
      { id: "other" },
      { preview_name: "pr-1" },
      { preview_id: null },
      { preview_id: "other" },
      { migration_tag: undefined },
      { migration_tag: "other" },
    ].map((fields) => ({
      response: (p, ok) =>
        p.endsWith("/first") && ok({ id: "first", migration_tag: "alchemy:v1", ...fields }),
    })),
  ]) {
    const f = Object.assign(await interrupted(t), change)
    if (change.read) f.read = () => (f.reads.length ? [reservation] : f.state)
    const before = structuredClone(f.state)
    await assert.rejects(f.run(confirm), /Unverified public UiContext lifecycle/)
    assert.deepEqual(f.state, before)
    assert.ok(f.events.every((event) => event === "confirm:53"))
  }
})

test("confirm checks full readback and cannot repeat a lost PUT", async (t) => {
  for (const lostAck of [false, true]) {
    const f = await interrupted(t)
    f.lostAck = lostAck
    f.read = () => (f.state[0].phase === "ready" ? [ready] : f.state)
    await assert.rejects(f.run(confirm))
    assert.deepEqual(f.state, [ready, sibling])
    assert.deepEqual(f.events, [
      "confirm:53",
      "confirm:53",
      lostAck ? `PUT /state/stacks/${key.stack}/stages/${key.stage}/output` : "creating",
    ])
  }
})

test("a contradictory immutable deployment blocks close before deletion", async (t) => {
  const f = await interrupted(t)
  f.state = [ready]
  f.response = (p, ok) => p.endsWith("/first") && ok({ ...f.latest, preview_name: "pr-2" })
  await assert.rejects(f.run({ ...confirm, action: "close" }))
  assert.deepEqual(f.events, [])
  assert.deepEqual(f.state, [ready])
})

test("an unapproved ID or later head cannot bootstrap state even for a matching creating row", async (t) => {
  for (const change of [{ previewId: "wrong" }, { head: "b".repeat(40) }]) {
    const f = await fixture(t)
    const row = { ...pending, head: change.head ?? pending.head }
    f.state = [row]
    await assert.rejects(f.run({ ...release, ...change }))
    assert.equal(f.opens, 0)
    assert.deepEqual(f.events, [])
    assert.deepEqual(f.state, [row])
  }
})

test("a stale PR cannot open the configured store", async (t) => {
  const f = await fixture(t)
  f.current = false
  f.state = [pending]
  await assert.rejects(f.run(release))
  assert.equal(f.opens, 0)
  assert.deepEqual(f.events, ["release-empty:53"])
  assert.deepEqual(f.state, [pending])
})

for (const [status, codes, success] of [
  [503, [10025], false],
  [404, [10025, 10000], false],
  [404, [10025], true],
]) {
  test(`reject raw ${status} / ${codes} / success=${success} before SDK decoding`, async (t) => {
    const f = await fixture(t)
    f.state = [pending]
    f.response = (p) =>
      p.endsWith("/immutable") &&
      Response.json(
        { success, errors: codes.map((code) => ({ code, message: "missing" })) },
        { status },
      )
    await assert.rejects(f.run(release))
    assert.deepEqual(f.state, [pending])
    assert.deepEqual(f.events, ["release-empty:53"])
  })
}

test("parent namespace without preview association is ambiguous", async (t) => {
  const f = await fixture(t)
  f.state = [pending]
  f.response = (p, ok) =>
    p.endsWith("/namespaces") &&
    ok([{ id: "db", script: parent }], { page: 1, per_page: 100, count: 1, total_count: 1 })
  await assert.rejects(f.run(release))
  assert.deepEqual(f.state, [pending])
  assert.deepEqual(f.events, ["release-empty:53"])
})

test("a non-HTTP store cannot bypass the one-write transport", async (t) => {
  const f = await fixture(t)
  let reads = 0
  await assert.rejects(
    f.run(release, {
      id: "local",
      getOutput: () => {
        reads++
        return Effect.succeed([])
      },
    }),
  )
  assert.equal(reads, 0)
})

test("HttpStateStore cannot send a second authenticated PUT after a lost acknowledgement", async (t) => {
  const f = await fixture(t)
  f.state = [pending]
  f.lostAck = true
  await assert.rejects(f.run(release))
  assert.deepEqual(f.events, [
    "release-empty:53",
    "release-empty:53",
    `PUT /state/stacks/${key.stack}/stages/${key.stage}/output`,
  ])
  assert.equal(f.auth, "Bearer inert")
  assert.equal(f.redirect, "error")
  assert.deepEqual(f.state, [])
})

test("only the empty #53 reservation is released after two exact absence checks", async (t) => {
  for (const row of [pending, deploying]) {
    const f = await fixture(t)
    f.state = [row, other]
    await f.run(release)
    assert.equal(f.opens, 1)
    assert.deepEqual(f.state, [other])
    assert.deepEqual(f.events, ["release-empty:53", "release-empty:53", "creating"])
    const pass = ["worker", "pr-53", "immutable", "namespaces"]
    assert.deepEqual(f.reads, [...pass, ...pass])
    await assert.rejects(f.run(release))
    assert.deepEqual(f.state, [other])
  }
})

test("release rejects stale, malformed, occupied or conflicting ownership before any write", async (t) => {
  const f = await fixture(t)
  const receipt = { ...deploying, namespaceId: "db", deploymentId: "deployment" }
  for (const [rows, override] of [
    [[], {}],
    [[other], { pr: 2 }],
    [[pending], { previewId: "pr-53" }],
    [[pending], { head: "b".repeat(40) }],
    [[deploying], { previewId: "wrong" }],
    [[pending, pending]],
    [[pending, { ...other, workerId: "wrong" }]],
    [[pending, { ...other, phase: "deploying", previewId: release.previewId }]],
    [[{ ...pending, previewId: release.previewId }]],
    [[receipt]],
    [[{ ...receipt, phase: "ready" }]],
  ]) {
    f.state = structuredClone(rows)
    await assert.rejects(
      f.run({ ...release, ...override }),
      /Unverified public UiContext lifecycle/,
    )
    assert.deepEqual(f.state, rows)
  }
  assert.ok(f.events.every((event) => event === "release-empty:53"))
  assert.deepEqual(f.reads, [])
})

test("ambiguous provider evidence or a changed PR or ledger cannot release capacity", async (t) => {
  for (const fail of [
    (p, ok) => p.endsWith("/worker") && ok({ ...worker, name: "wrong" }),
    (p, ok) => p.endsWith("/worker") && ok({ ...worker, id: "wrong" }),
    (p, ok, missing) => p.endsWith("/pr-53") && missing(10000),
    (p, ok) => p.endsWith("/immutable") && ok(preview),
    (p, ok) => p.endsWith("/namespaces") && ok([], { total_count: 1 }),
    ...[{ id: "immutable" }, { id: "other", slug: "pr-53" }, { id: "other" }].map(
      (preview) => (p, ok) =>
        p.endsWith("/namespaces") &&
        ok([{ id: "db", script: parent, preview }], {
          page: 1,
          per_page: 100,
          count: 1,
          total_count: 1,
        }),
    ),
    "stale",
    "drift",
    "reappeared",
  ]) {
    const f = await fixture(t)
    f.state = [pending]
    if (fail === "stale") f.current = [true, false]
    else if (fail === "drift") f.read = () => (f.reads.length ? [pending, other] : [pending])
    else if (fail === "reappeared")
      f.response = (p, ok) => f.reads.length > 4 && p.endsWith("/pr-53") && ok(preview)
    else f.response = fail
    await assert.rejects(f.run(release), /Unverified public UiContext lifecycle/)
    assert.deepEqual(f.state, [pending])
    assert.ok(f.events.every((event) => event === "release-empty:53"))
  }
})

test("failed release readback is not retried", async (t) => {
  const f = await fixture(t)
  f.state = [pending]
  f.read = () => [pending]
  await assert.rejects(f.run(release), /Unverified public UiContext lifecycle/)
  assert.deepEqual(f.events, ["release-empty:53", "release-empty:53", "released"])
})

test("the exact public URL identifies the parent when Cloudflare omits worker_name", async (t) => {
  const f = await fixture(t)
  f.created = {
    id: preview.id,
    name: "pr-1",
    slug: "pr-1",
    urls: [`https://pr-1-${parent}.team.workers.dev`],
  }
  const receipt = await f.run()
  assert.equal(receipt.previewId, preview.id)
  assert.equal(receipt.namespaceId, "db")
  assert.equal(receipt.phase, "ready")
  assert.deepEqual(f.state, [receipt])
  assert.equal((await f.run({ action: "close" })).status, "removed")
  assert.deepEqual(f.state, [])
})

test("a conflicting creation URL stops before deployment and retains the reservation", async (t) => {
  const f = await fixture(t)
  f.created = { ...preview, urls: [`https://pr-2-${parent}.team.workers.dev`] }
  await assert.rejects(f.run(), /Unverified public UiContext lifecycle/)
  assert.equal(f.state[0].phase, "creating")
  assert.deepEqual(f.events, ["deploy:1", "creating", `POST ${path}?ignore_base_config=true`])
})

test("a caller cannot change Alchemy ownership through the returned receipt", async (t) => {
  const f = await fixture(t)
  const store = await Effect.runPromise(InMemoryService())
  const receipt = await f.run({}, store)
  const expected = { ...receipt }
  Reflect.set(receipt, "previewId", "replacement")
  assert.deepEqual(await Effect.runPromise(store.getOutput(key)), [expected])
})

for (const invalid of [
  { siteKey: "" },
  { turnstileSecret: undefined },
  { throttleNamespaceId: 0 },
  { ipSalt: Redacted.make("short") },
  { directory: "relative" },
]) {
  test(`invalid ${Object.keys(invalid)[0]} cannot reserve or mutate a preview`, async (t) => {
    const f = await fixture(t)
    await assert.rejects(f.run(invalid), /Unverified public UiContext lifecycle/)
    assert.deepEqual(f.events, [])
    assert.equal(f.state, undefined)
  })
}

test("persist before mutations, update at capacity and verify removal by immutable ID", async (t) => {
  const f = await fixture(t)
  const receipt = await f.run()
  assert.equal(receipt.namespaceId, "db")
  assert.deepEqual(f.body, { name: "pr-1" })
  assert.deepEqual(f.events, [
    "deploy:1",
    "creating",
    `POST ${path}?ignore_base_config=true`,
    "deploying",
    "deploy:1",
    `POST /accounts/account/workers/scripts/${parent}/assets-upload-session`,
    `POST /accounts/account/workers/workers/${parent}/previews/immutable/deployments`,
    "ready",
  ])
  f.preview = undefined
  f.timeout = true
  for (let pr = 2; pr <= 5; pr++) await assert.rejects(f.run({ pr }))
  assert.equal(f.state.length, 5)
  f.preview = preview
  f.events = []
  await assert.rejects(f.run({ pr: 6 }))
  await assert.rejects(f.run({ pr: 2 }))
  for (const mismatch of [
    { accountId: "other" },
    { workerId: "other" },
    { repository: "other/repo" },
    { label: "other" },
  ])
    await assert.rejects(f.run({ ...mismatch, action: "close" }))
  assert.deepEqual(f.events, [])
  const update = await f.run({ head: "b".repeat(40) })
  assert.equal(update.deploymentId, "second")
  assert.equal(update.namespaceId, "db")
  f.events = []
  f.linger = true
  await assert.rejects(f.run({ action: "close" }))
  assert.equal(f.state.length, 5)
  f.db = undefined
  assert.equal((await f.run({ action: "close", turnstileSecret: undefined })).status, "removed")
  assert.equal(f.state.length, 4)
  assert.deepEqual(
    f.events.filter((x) => x.startsWith("DELETE")),
    [`DELETE ${path}/immutable`],
  )
})

test("no adoption, stale mutation or replay after uncertain creation", async (t) => {
  const f = await fixture(t)
  f.preview = preview
  f.db = "db"
  await assert.rejects(f.run())
  f.preview = f.db = undefined
  f.current = false
  await assert.rejects(f.run())
  assert.equal(f.state, undefined)
  f.current = true
  f.timeout = true
  await assert.rejects(f.run())
  await assert.rejects(f.run())
  await assert.rejects(f.run({ action: "close" }))
  assert.equal(f.state[0].phase, "creating")
  assert.equal(f.events.filter((x) => x.startsWith("POST")).length, 1)
})

test("a stale close cannot delete; an ambiguous delete is not repeated", async (t) => {
  const f = await fixture(t)
  f.preview = preview
  f.db = "db"
  f.latest = {
    id: "first",
    preview_id: preview.id,
    preview_name: preview.name,
    migration_tag: "alchemy:v1",
  }
  f.state = [
    {
      accountId: "account",
      workerId: "worker",
      repository: "org/repo",
      label: "team",
      pr: 1,
      head: "a".repeat(40),
      host: `pr-1-${parent}.team.workers.dev`,
      phase: "ready",
      previewId: preview.id,
      namespaceId: "db",
      deploymentId: "first",
    },
  ]
  f.current = false
  await assert.rejects(f.run({ action: "close" }))
  assert.deepEqual(f.events, ["close:1"])
  f.current = true
  f.linger = true
  await assert.rejects(f.run({ action: "close" }))
  assert.equal(f.state[0].phase, "removing")
  f.preview = preview
  await assert.rejects(f.run({ action: "close" }))
  f.preview = f.db = undefined
  assert.equal((await f.run({ action: "close" })).status, "removed")
  assert.deepEqual(f.state, [])
  assert.deepEqual(
    f.events.filter((x) => x.startsWith("DELETE")),
    [`DELETE ${path}/immutable`],
  )
})

test("a changed namespace blocks confirmation, replay and cleanup", async (t) => {
  const f = await fixture(t)
  await f.run()
  f.nextDb = "other"
  await assert.rejects(f.run())
  assert.equal(f.state[0].phase, "deploying")
  assert.equal(f.state[0].namespaceId, "db")
  f.events = []
  await assert.rejects(f.run())
  await assert.rejects(f.run({ action: "close" }))
  assert.deepEqual(f.events, [])
})
