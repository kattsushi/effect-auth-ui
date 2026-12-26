import * as Effect from "effect/Effect"
import { inspectPreview } from "./evidence.mjs"
import { previewTargets, selectChanges } from "./index.mjs"

const valid = (value, pattern) => typeof value === "string" && pattern.test(value)
const id = (value) => valid(value, /^[A-Za-z0-9_-]+$/)

// Both the review and the reports are archived trusted inputs, not the latest build.
function ownership(review, reports, saved) {
  const { accountId, repository, pr, head, artifactSha256, workerId, label, appId, audience } =
    review
  if (
    !Number.isSafeInteger(pr) ||
    pr < 1 ||
    !valid(repository, /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/) ||
    !valid(head, /^[a-f0-9]{40}$/) ||
    !valid(artifactSha256, /^[a-f0-9]{64}$/) ||
    ![accountId, workerId, appId, audience].every(id)
  )
    throw new Error("Invalid UiContext review")

  const selected = selectChanges(previewTargets(`pr-${pr}`, label), reports)
  if (selected.length !== 1 || selected[0].example !== "uicontext")
    throw new Error("Expected only UiContext")
  const { example, stage, host, hash } = selected[0]
  const { previewId, namespaceId } = saved
  const receipt = {
    accountId,
    repository,
    pr,
    head,
    artifactSha256,
    workerId,
    label,
    appId,
    audience,
    example,
    stage,
    host,
    hash,
    previewId,
    namespaceId,
  }
  if (
    !id(previewId) ||
    /^pr-/i.test(previewId) ||
    !id(namespaceId) ||
    new Set([workerId, previewId, namespaceId]).size !== 3 ||
    Object.keys(saved).length !== Object.keys(receipt).length ||
    !Object.entries(receipt).every(
      ([key, value]) => Object.hasOwn(saved, key) && saved[key] === value,
    )
  )
    throw new Error("Unowned UiContext preview")
  return Object.freeze(receipt)
}

// Caller holds the PR lock. No default provider, name-based fallback or namespace delete.
export async function closeUiContext(review, reports, saved, driver) {
  const owned = ownership(review, reports, saved)
  const api = driver.api
  if (!api || (await driver.isCurrent(owned)) !== true) throw new Error("Stale UiContext receipt")
  const inspect = () => Effect.runPromise(inspectPreview(owned, owned, api))
  let evidence = await inspect()
  if (evidence.status === "present") {
    if ((await driver.isolated(owned)) !== true) throw new Error("Unverified namespace isolation")
    await driver.removeById(owned)
    evidence = await inspect()
  }
  if (evidence.status !== "removed") throw new Error("UiContext cleanup incomplete")
  if ((await driver.clearIfCurrent(owned)) !== true) throw new Error("UiContext receipt changed")
  return evidence.status
}
