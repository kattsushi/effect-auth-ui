import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { none } from "@distilled.cloud/cloudflare/Retry"
import { createPreview, deletePreview } from "@distilled.cloud/cloudflare/workers"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { inspectPublicUiContext, matchesPublicParent, verifyEmptyRemoval } from "./evidence.mjs"
import { previewTargets } from "./index.mjs"
import {
  deployPublicUiContext,
  validPublicDeploymentInputs,
  verifyPublicDeployment,
} from "./public-deployment.mjs"

export const confirmationHead = "81ad1500ecbe7403bd6c10ff02878de3f4c07303"
const key = { stack: "EffectAuthUiUiContextOwnership", stage: "previews" }
const parent = "effect-auth-ui-uicontext-main"
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value)
const headSha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value)
const stop = () => Effect.fail(new Error("Unverified public UiContext lifecycle"))

function target(pr, label) {
  if (!Number.isSafeInteger(pr)) throw new Error("Invalid PR")
  return previewTargets(`pr-${pr}`, label).find((item) => item.example === "uicontext")
}

// Validate the whole shared ledger before trusting either capacity or ownership.
function validate(rows, scope) {
  if (!Array.isArray(rows) || rows.length > 5) return false
  const prs = new Set()
  const resources = new Set([scope.workerId])
  for (const row of rows) {
    if (
      !Object.entries(scope).every(([k, v]) => row[k] === v) ||
      prs.has(row.pr) ||
      row.host !== target(row.pr, scope.label).host ||
      !headSha(row.head)
    )
      return false
    prs.add(row.pr)
    const { phase, previewId, namespaceId, deploymentId } = row
    if (phase === "creating") {
      if ([previewId, namespaceId, deploymentId].some((v) => v !== undefined)) return false
      continue
    }
    if (!id(previewId) || /^pr-/i.test(previewId) || resources.has(previewId)) return false
    resources.add(previewId)
    if (phase === "deploying" && namespaceId === undefined && deploymentId === undefined) continue
    if (
      !["ready", "deploying", "removing"].includes(phase) ||
      !id(deploymentId) ||
      !id(namespaceId) ||
      resources.has(namespaceId)
    )
      return false
    resources.add(namespaceId)
  }
  return true
}

// HttpStateStore retries transient failures internally. Consume the single PUT
// before sending it, even when the server's acknowledgement never arrives.
function oneWrite(send) {
  let sent = false
  return async (url, init) => {
    if (
      sent ||
      init.method !== "PUT" ||
      url.pathname !== `/state/stacks/${key.stack}/stages/${key.stage}/output`
    )
      return new Response(null, { status: 409 })
    sent = true
    return send(url, { ...init, redirect: "error" })
  }
}

// The trusted workflow must serialize ALL PRs from read through final write. No CAS.
export const reconcilePublicUiContext = Effect.fn("UiContext.reconcile")(
  function* (input, { store, isCurrent, openStore, approvedDigest }) {
    const { accountId, workerId, repository, label, pr, head, action } = input
    if (
      ![accountId, workerId].every(id) ||
      workerId === parent ||
      typeof repository !== "string" ||
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
      !["deploy", "close", "release-empty", "confirm"].includes(action) ||
      !headSha(head)
    )
      return yield* stop()
    const scope = { accountId, workerId, repository, label }
    const { host, stage, example } = target(pr, label)
    const identity = { ...scope, pr, head, host }
    const config = { ...identity, stage, example }
    const check = () =>
      isCurrent({ repository, pr, head, action }).pipe(
        Effect.flatMap((ok) => (ok === true ? Effect.void : stop())),
      )
    const observedId = action === "release-empty" ? input.previewId : undefined
    if (action === "release-empty") {
      const previewId = observedId
      if (
        pr !== 53 ||
        !id(previewId) ||
        /^pr-/i.test(previewId) ||
        previewId === workerId ||
        createHash("sha256").update(`${head}:${previewId}`).digest("hex") !== approvedDigest
      )
        return yield* stop()
    }
    if (
      action === "confirm" &&
      (pr !== 53 || repository !== "kattsushi/effect-auth-ui" || head !== confirmationHead)
    )
      return yield* stop()
    if (action === "release-empty" || action === "confirm") {
      yield* check()
      store = yield* openStore
      if (store.id !== "cloudflare-http") return yield* stop()
    }
    const rows = yield* store
      .getOutput(key)
      .pipe(Effect.map((value) => (value === undefined ? [] : value)))
    if (!validate(rows, scope)) return yield* stop()
    const saved = rows.find((row) => row.pr === pr)
    const others = rows.filter((row) => row.pr !== pr)
    const write = (value) => {
      if (!validate(value, scope)) return stop()
      return store.setOutput({ ...key, value })
    }
    const save = (row) => write(row ? [...others, row] : others)
    const inspect = () => inspectPublicUiContext(config, saved)
    const request = { accountId, workerId }
    function* commitOnce(value) {
      yield* check()
      if (!isDeepStrictEqual(yield* store.getOutput(key), rows)) return yield* stop()
      yield* write(value).pipe(Effect.updateService(FetchHttpClient.Fetch, oneWrite))
      if (!isDeepStrictEqual(yield* store.getOutput(key), value)) return yield* stop()
    }

    if (action === "confirm") {
      const previewId = saved?.previewId
      if (!isDeepStrictEqual(saved, { ...identity, phase: "deploying", previewId }))
        return yield* stop()
      // A pending row has no namespace receipt. Discover it, never adopt it by name.
      const live = yield* inspectPublicUiContext(config)
      if (live.status !== "present" || live.previewId !== previewId) return yield* stop()
      const { namespaceId } = live
      const deploymentId = yield* verifyPublicDeployment({ ...request, previewId }, stage)
      const digest = createHash("sha256")
        .update(
          JSON.stringify([
            repository,
            pr,
            head,
            host,
            workerId,
            previewId,
            deploymentId,
            namespaceId,
          ]),
        )
        .digest("hex")
      if (digest !== approvedDigest) return yield* stop()
      const receipt = { ...saved, deploymentId, namespaceId, phase: "ready" }
      yield* commitOnce(rows.map((row) => (row === saved ? receipt : row)))
      return { status: "confirmed" }
    }

    if (action === "release-empty") {
      const previewId = observedId
      if (
        others.some((row) =>
          [row.previewId, row.namespaceId, row.deploymentId].includes(previewId),
        ) ||
        !(
          isDeepStrictEqual(saved, { ...identity, phase: "creating" }) ||
          isDeepStrictEqual(saved, { ...identity, phase: "deploying", previewId })
        )
      )
        return yield* stop()
      yield* verifyEmptyRemoval(config, previewId)
      yield* verifyEmptyRemoval(config, previewId)
      yield* commitOnce(others)
      return { status: "released" }
    }

    if (action === "close") {
      if (!saved) return { status: "unowned" }
      if (!["ready", "removing"].includes(saved.phase)) return yield* stop()
      let evidence = yield* inspect()
      if (evidence.status === "present") {
        if (saved.phase !== "ready") return yield* stop()
        yield* verifyPublicDeployment(
          { ...request, previewId: saved.previewId },
          stage,
          saved.deploymentId,
        )
        yield* check()
        yield* save({ ...saved, phase: "removing" })
        yield* deletePreview({ ...request, previewId: saved.previewId })
        evidence = yield* inspect()
      }
      if (evidence.status !== "removed") return yield* stop()
      yield* check()
      yield* save()
      return evidence
    }

    if (saved ? saved.phase !== "ready" : rows.length >= 5) return yield* stop()
    const deployment = { ...input, ...config }
    if (!validPublicDeploymentInputs(deployment)) return yield* stop()
    const before = yield* inspect()
    let previewId = saved?.previewId
    if (!saved) {
      if (before.status !== "not-found") return yield* stop()
      yield* check()
      yield* save({ ...identity, phase: "creating" })
      const created = yield* createPreview({ ...request, name: stage, ignoreBaseConfig: true })
      if (
        !matchesPublicParent(created, parent, host) ||
        created.name !== stage ||
        created.slug !== stage
      )
        return yield* stop()
      previewId = created.id
      yield* save({ ...identity, previewId, phase: "deploying" })
      yield* check()
    } else {
      if (before.status !== "present") return yield* stop()
      yield* check()
      yield* save({ ...saved, head, phase: "deploying" })
    }
    const { deploymentId } = yield* deployPublicUiContext({
      ...deployment,
      previewId,
      previousDeploymentId: saved?.deploymentId ?? null,
    })
    const after = yield* inspect()
    if (after.status !== "present" || after.previewId !== previewId) return yield* stop()
    const receipt = {
      ...identity,
      previewId,
      deploymentId,
      namespaceId: after.namespaceId,
      phase: "ready",
    }
    yield* save(receipt)
    return { ...receipt }
  },
  none,
  Effect.catchCause(stop),
)
