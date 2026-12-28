import { none } from "@distilled.cloud/cloudflare/Retry"
import {
  createPreview,
  deletePreview,
  getPreviewDeployment,
} from "@distilled.cloud/cloudflare/workers"
import * as Effect from "effect/Effect"
import { inspectPublicUiContext, matchesPublicParent } from "./evidence.mjs"
import { previewTargets } from "./index.mjs"
import { deployPublicUiContext, validPublicDeploymentInputs } from "./public-deployment.mjs"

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

// The trusted workflow must serialize ALL PRs from read through final write. No CAS.
export const reconcilePublicUiContext = Effect.fn("UiContext.reconcile")(
  function* (input, { store, isCurrent }) {
    const { accountId, workerId, repository, label, pr, head, action } = input
    if (
      ![accountId, workerId].every(id) ||
      workerId === parent ||
      typeof repository !== "string" ||
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
      !["deploy", "close"].includes(action) ||
      !headSha(head)
    )
      return yield* stop()
    const scope = { accountId, workerId, repository, label }
    const { host, stage, example } = target(pr, label)
    const identity = { ...scope, pr, head, host }
    const config = { ...identity, stage, example }
    const rows = yield* store
      .getOutput(key)
      .pipe(Effect.map((value) => (value === undefined ? [] : value)))
    if (!validate(rows, scope)) return yield* stop()
    const saved = rows.find((row) => row.pr === pr)
    const others = rows.filter((row) => row.pr !== pr)
    const save = (row) => {
      const value = row ? [...others, row] : others
      if (!validate(value, scope)) return stop()
      return store.setOutput({ ...key, value })
    }
    const check = () =>
      isCurrent({ repository, pr, head, action }).pipe(
        Effect.flatMap((ok) => (ok === true ? Effect.void : stop())),
      )
    const inspect = () => inspectPublicUiContext(config, saved)
    const request = { accountId, workerId }
    function* latest(previewId, deploymentId) {
      const live = yield* getPreviewDeployment({ ...request, previewId, deploymentId: "latest" })
      if (
        live.id !== deploymentId ||
        live.previewId !== previewId ||
        live.previewName !== stage ||
        live.migrationTag !== "alchemy:v1"
      )
        return yield* stop()
    }

    if (action === "close") {
      if (!saved) return { status: "unowned" }
      if (!["ready", "removing"].includes(saved.phase)) return yield* stop()
      let evidence = yield* inspect()
      if (evidence.status === "present") {
        if (saved.phase !== "ready") return yield* stop()
        yield* latest(saved.previewId, saved.deploymentId)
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
    yield* latest(previewId, deploymentId)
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
