import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fromApiToken } from "@distilled.cloud/cloudflare/Credentials"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { InMemoryService } from "alchemy/State"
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
  const f = { events: [], current: true }
  const store = {
    getOutput(request) {
      assert.deepEqual(request, key)
      return Effect.succeed(structuredClone(f.state))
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
  const transport = async (url, { method, body }) => {
    const p = url.pathname
    if (method !== "GET") f.events.push(`${method} ${p}${url.search}`)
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
    if (method === "GET" && p.endsWith("/latest")) return f.latest ? ok(f.latest) : missing(10222)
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
        preview_id: preview.id,
        preview_name: preview.name,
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
          isCurrent: ({ action, pr }) =>
            Effect.sync(() => {
              f.events.push(`${action}:${pr}`)
              return f.current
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
