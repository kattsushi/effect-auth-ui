import assert from "node:assert/strict"
import test from "node:test"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Alchemist from "alchemy/Alchemist"
import { CredentialsFromEnv } from "@distilled.cloud/cloudflare/Credentials"
import * as Layer from "effect/Layer"
import { deliverUiContext } from "./deliver-uicontext.mjs"

const repo = { full_name: "example/ui" }
const head = "a".repeat(40)
const base = "b".repeat(40)
const pr = {
  number: 42,
  state: "open",
  head: { repo, sha: head },
  base: { repo, ref: "master", sha: base },
}
const run = {
  name: "CI",
  path: ".github/workflows/ci.yml",
  event: "pull_request",
  status: "completed",
  conclusion: "success",
  head_repository: repo,
  head_sha: head,
  pull_requests: [pr],
}
const close = {
  ...run,
  name: "Preview closed",
  path: ".github/workflows/preview-closed.yml",
  display_title: `pr-42@${head}`,
  pull_requests: [],
  head_sha: base,
}
const env = {
  CI: "true",
  UICONTEXT_ENABLED: "true",
  GITHUB_REPOSITORY: repo.full_name,
  UI_DIRECTORY: "/stage",
  CLOUDFLARE_ACCOUNT_ID: "account",
  CLOUDFLARE_API_TOKEN: "fixture",
  WORKERS_SUBDOMAIN: "demo",
  UICONTEXT_WORKER_ID: "worker",
  UICONTEXT_THROTTLE_ID: "12",
  UICONTEXT_SITE_KEY: "site",
  UICONTEXT_TURNSTILE_SECRET: "secret",
  UICONTEXT_IP_SALT: "s".repeat(32),
}
const host = "pr-42-effect-auth-ui-uicontext-main.demo.workers.dev"
const ready = { phase: "ready", host }
const forbid = () => assert.fail("unexpected operation")

test("installed Alchemist and Distilled services are available without opening state", () => {
  assert.equal(typeof Alchemist.State.store, "function")
  assert.ok(Layer.isLayer(Alchemist.layer()))
  assert.ok(Layer.isLayer(CredentialsFromEnv))
})

test("disabled, malformed and stale signals never reach state", async () => {
  const inert = { pull: forbid, changed: forbid, reconcile: forbid }
  for (const delta of [{ CI: "false" }, { UICONTEXT_ENABLED: "" }, { UI_DIRECTORY: "" }])
    assert.equal(await deliverUiContext(run, { ...env, ...delta }, inert), undefined)
  for (const event of [
    { ...run, head_sha: base },
    { ...run, pull_requests: [pr, pr] },
    { ...run, pull_requests: [{ ...pr, base: { ...pr.base, sha: "-bad" } }] },
    { ...close, display_title: `pr-42@${head} extra` },
    { ...close, head_repository: null },
    { ...close, conclusion: "failure" },
  ])
    assert.equal(await deliverUiContext(event, env, inert), undefined)
  for (const live of [
    { ...pr, state: "closed" },
    { ...pr, head: { repo, sha: base } },
    { ...pr, base: { repo, ref: "other" } },
    { ...pr, head: { sha: head, repo: null } },
  ])
    assert.equal(await deliverUiContext(run, env, { ...inert, pull: () => live }), undefined)
  assert.equal(await deliverUiContext(close, env, { ...inert, pull: () => pr }), undefined)
  assert.equal(
    await deliverUiContext(run, env, { ...inert, pull: () => pr, changed: () => false }),
    undefined,
  )
})

test("only a changed, still-current ready preview yields its protected URL", async () => {
  for (const [receipt, last, url] of [
    [ready, pr, `https://${host}/`],
    [ready, { ...pr, state: "closed" }, undefined],
    [{ phase: "deploying", host }, pr, undefined],
  ]) {
    let reads = 0
    const result = await deliverUiContext(run, env, {
      pull: (number) => {
        assert.equal(number, 42)
        return ++reads === 3 ? last : pr
      },
      changed: (a, b) => {
        assert.deepEqual([a, b], [base, head])
        return true
      },
      reconcile: async (input, isCurrent) => {
        assert.deepEqual(
          {
            ...input,
            turnstileSecret: Redacted.value(input.turnstileSecret),
            ipSalt: Redacted.value(input.ipSalt),
          },
          {
            action: "deploy",
            pr: 42,
            head,
            repository: repo.full_name,
            accountId: "account",
            workerId: "worker",
            label: "demo",
            directory: "/stage",
            throttleNamespaceId: 12,
            siteKey: "site",
            turnstileSecret: "secret",
            ipSalt: "s".repeat(32),
          },
        )
        assert.equal(await Effect.runPromise(isCurrent()), true)
        return receipt
      },
    })
    assert.equal(result, url)
    assert.equal(reads, receipt === ready ? 3 : 2)
  }
})

test("close uses the relay head without assets or selection and rechecks a reopen", async () => {
  let live = { ...pr, state: "closed", base: { repo, ref: "other" } }
  let calls = 0
  assert.equal(
    await deliverUiContext(
      close,
      { ...env, UI_DIRECTORY: "" },
      {
        changed: forbid,
        pull: () => live,
        reconcile: async (input, isCurrent) => {
          calls++
          assert.deepEqual(input, {
            action: "close",
            pr: 42,
            head,
            repository: repo.full_name,
            accountId: "account",
            workerId: "worker",
            label: "demo",
          })
          live = pr
          assert.equal(await Effect.runPromise(isCurrent()), false)
          return { status: "unowned" }
        },
      },
    ),
    undefined,
  )
  assert.equal(calls, 1)
})
