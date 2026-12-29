import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fromApiToken } from "@distilled.cloud/cloudflare/Credentials"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { deployPublicUiContext } from "../infra/example-previews/public-deployment.mjs"

const parent = "effect-auth-ui-uicontext-main"
const host = `pr-43-${parent}.fixture.workers.dev`
const previews = `/accounts/account/workers/workers/${parent}/previews`
const preview = { id: "immutable", name: "pr-43", slug: "pr-43", worker_name: parent }
const base = `${previews}/immutable/deployments`
const input = {
  accountId: "account",
  previewId: "immutable",
  stage: "pr-43",
  label: "fixture",
  host,
  previousDeploymentId: null,
  throttleNamespaceId: 8888,
  siteKey: "public-key",
  turnstileSecret: Redacted.make("test-only"),
  ipSalt: Redacted.make("s".repeat(32)),
}
const deployment = {
  id: "previous",
  preview_id: "immutable",
  preview_name: "pr-43",
  migration_tag: "alchemy:v1",
}

async function fixture(t, latest, identity = preview, created = { ...deployment, id: "next" }) {
  const directory = await mkdtemp(join(tmpdir(), "eau-assets-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, "index.html"), "fixture")
  const calls = []
  const ok = (result) => Response.json({ success: true, result })
  const transport = async (url, { method, body }) => {
    calls.push({ path: `${method} ${url.pathname}`, body })
    if (method === "GET" && !url.pathname.includes("/deployments/"))
      return identity
        ? ok(identity)
        : Response.json(
            { success: false, errors: [{ code: 10025, message: "no preview" }] },
            { status: 404 },
          )
    if (method === "GET")
      return latest
        ? ok(latest)
        : Response.json(
            { success: false, errors: [{ code: 10222, message: "no deployment" }] },
            { status: 404 },
          )
    if (url.pathname.endsWith("assets-upload-session")) {
      const { manifest } = JSON.parse(await new Response(body).text())
      return ok({ jwt: "session", buckets: [[manifest["/index.html"].hash]] })
    }
    if (url.pathname.endsWith("assets/upload")) return ok({ jwt: "completed" })
    latest = created
    return ok(created)
  }
  function run(overrides = {}) {
    return Effect.runPromise(
      deployPublicUiContext({ ...input, directory, ...overrides }).pipe(
        Effect.provide(NodeServices.layer),
        Effect.provide(
          fromApiToken({ apiToken: Redacted.make("inert"), apiBaseUrl: "https://offline.invalid" }),
        ),
        Effect.provide(FetchHttpClient.layer),
        Effect.provideService(FetchHttpClient.Fetch, transport),
      ),
    )
  }
  return { run, calls }
}

for (const latest of [null, deployment])
  test(`native multipart: ${latest ? "preserve" : "initialize"} SQLite Sandbox`, async (t) => {
    const { run, calls } = await fixture(t, latest)
    assert.deepEqual(await run({ previousDeploymentId: latest?.id ?? null }), {
      deploymentId: "next",
    })
    assert.deepEqual(
      calls.map((c) => c.path),
      [
        `GET ${previews}/immutable`,
        `GET ${base}/latest`,
        ...(latest ? [`GET ${base}/previous`] : []),
        `POST /accounts/account/workers/scripts/${parent}/assets-upload-session`,
        `POST /accounts/account/workers/assets/upload`,
        `POST ${base}`,
        `GET ${base}/latest`,
        `GET ${base}/next`,
      ],
    )
    const posts = calls.filter(({ path }) => path.startsWith("POST"))
    const { manifest } = JSON.parse(await new Response(posts[0].body).text())
    assert.deepEqual(Object.keys(manifest), ["/index.html"])
    assert.equal(
      await posts[1].body.get(manifest["/index.html"].hash).text(),
      Buffer.from("fixture").toString("base64"),
    )
    const form = posts[2].body
    assert.deepEqual([...form.keys()].sort(), ["metadata", "worker.js"])
    const file = form.get("worker.js")
    assert.equal(file.type, "application/javascript+module")
    assert.match(await file.text(), /export\s*\{[^}]*Sandbox[^}]*\}/)
    assert.deepEqual(JSON.parse(await new Response(form.get("metadata")).text()), {
      main_module: "worker.js",
      compatibility_date: "2026-10-01",
      compatibility_flags: ["nodejs_compat"],
      assets: {
        jwt: "completed",
        config: { run_worker_first: true, html_handling: "none", not_found_handling: "none" },
      },
      ...(!latest && { migrations: { new_tag: "alchemy:v1", new_sqlite_classes: ["Sandbox"] } }),
      env: {
        ASSETS: { type: "assets" },
        DB: { type: "durable_object_namespace", class_name: "Sandbox" },
        THROTTLE: { type: "ratelimit", namespace_id: "8888", simple: { limit: 60, period: 60 } },
        HOST: { type: "plain_text", text: host },
        STAGE: { type: "plain_text", text: "pr-43" },
        SITE_KEY: { type: "plain_text", text: "public-key" },
        TURNSTILE_SECRET: { type: "secret_text", text: "test-only" },
        IP_SALT: { type: "secret_text", text: "s".repeat(32) },
      },
    })
  })

test("optional echoes require both scoped reads even after a sparse POST", async (t) => {
  const sparse = { id: "next", migration_tag: "alchemy:v1" }
  const { run, calls } = await fixture(t, null, preview, sparse)
  assert.deepEqual(await run(), { deploymentId: "next" })
  assert.deepEqual(
    calls.slice(-2).map((c) => c.path),
    [`GET ${base}/latest`, `GET ${base}/next`],
  )
  for (const change of [
    { preview_id: "other" },
    { preview_name: "other" },
    { migration_tag: undefined },
    { id: "latest" },
    { id: "previous" },
  ]) {
    const bad = await fixture(t, deployment, preview, { ...sparse, ...change })
    await assert.rejects(
      bad.run({ previousDeploymentId: "previous" }),
      /Unverified UiContext deployment/,
    )
    assert.equal(bad.calls.at(-1).path, `POST ${base}`)
  }
})

test("reject name lookups, wrong host or stage and missing protections before HTTP", async (t) => {
  const { run, calls } = await fixture(t, null)
  for (const override of [
    { previewId: "pr-43" },
    { previewId: "PR-44" },
    { previousDeploymentId: "latest" },
    { previewId: "../other" },
    { host: "other" },
    { stage: "main" },
    { turnstileSecret: undefined },
    { siteKey: "" },
    { ipSalt: Redacted.make("short") },
    { throttleNamespaceId: 0 },
    { previousDeploymentId: undefined },
  ])
    await assert.rejects(run(override), /Invalid UiContext deployment/)
  assert.deepEqual(calls, [])
})

test("reject aliases and missing or conflicting preview identity before any POST", async (t) => {
  for (const [previewId, identity] of [
    ["staging", preview],
    ["immutable", null],
    ["immutable", { ...preview, id: undefined }],
    ["immutable", { ...preview, name: "pr-44" }],
    ["immutable", { ...preview, slug: "pr-44" }],
    ["immutable", { ...preview, worker_name: "other" }],
    ["immutable", { ...preview, worker_name: "other", urls: [`https://${host}`] }],
    ["immutable", { ...preview, worker_name: undefined }],
    ["immutable", { ...preview, urls: [`https://${host}.invalid`] }],
    ["immutable", { ...preview, worker_name: undefined, urls: [`http://${host}`] }],
    ["immutable", { ...preview, worker_name: undefined, urls: [`https://${host}`, "other"] }],
  ]) {
    const { run, calls } = await fixture(t, null, identity)
    await assert.rejects(run({ previewId }), /Unverified UiContext deployment/)
    assert.deepEqual(
      calls.map((c) => c.path),
      [`GET ${previews}/${previewId}`],
    )
  }
})

test("reject latest deployment from another preview or stage before any POST", async (t) => {
  for (const mismatch of [{ preview_id: "other" }, { preview_name: "pr-44" }]) {
    const { run, calls } = await fixture(t, { ...deployment, ...mismatch })
    await assert.rejects(
      run({ previousDeploymentId: "previous" }),
      /Unverified UiContext deployment/,
    )
    assert.deepEqual(
      calls.map((c) => c.path),
      [`GET ${previews}/immutable`, `GET ${base}/latest`],
    )
  }
})

test("do not initialize over an existing deployment or reset a missing or unknown migration", async (t) => {
  for (const [latest, previousDeploymentId] of [
    [deployment, null],
    [null, "previous"],
    [{ ...deployment, migration_tag: null }, "previous"],
    [deployment, "stale"],
  ]) {
    const { run, calls } = await fixture(t, latest)
    await assert.rejects(run({ previousDeploymentId }), /Unverified UiContext deployment/)
    assert.deepEqual(
      calls.map((c) => c.path),
      [`GET ${previews}/immutable`, `GET ${base}/latest`],
    )
  }
})
