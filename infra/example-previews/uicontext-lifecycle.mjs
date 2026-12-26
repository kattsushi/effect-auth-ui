import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import * as Effect from "effect/Effect"
import { inspectPreview } from "./evidence.mjs"
import { previewTargets, selectChanges } from "./index.mjs"

const valid = (value, pattern) => typeof value === "string" && pattern.test(value)
const id = (value) => valid(value, /^[A-Za-z0-9_-]+$/)

// Both the review and the reports are archived trusted inputs, not the latest build.
function reviewedIdentity(review, reports) {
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
  return Object.freeze({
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
  })
}

function ownership(identity, saved) {
  if (!saved || typeof saved !== "object") throw new Error("Unowned UiContext preview")
  const { workerId } = identity
  const { previewId, namespaceId } = saved
  const receipt = { ...identity, previewId, namespaceId }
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

// A PR slot holds either an intent or the original close receipt. Only undefined is empty.
export async function prepareUiContext(review, reports, driver) {
  const identity = reviewedIdentity(review, reports)
  if ((await driver.isLocked(identity)) !== true) throw new Error("UiContext PR lock required")
  const saved = await driver.read(identity)
  if (saved !== undefined) {
    const owned = ownership(identity, saved)
    if ((await driver.isCurrent(owned)) !== true) throw new Error("Stale UiContext receipt")
    return owned
  }

  const proof = await driver.protection(identity)
  const api = driver.api
  if (!api || !isDeepStrictEqual(proof, { verified: true, exactEmails: true }))
    throw new Error("Unverified UiContext protection")
  const evidence = await Effect.runPromise(inspectPreview(identity, undefined, api))
  if (evidence.status !== "not-found") throw new Error("Unowned existing preview")

  const intent = Object.freeze({ operationId: randomUUID(), identity })
  if ((await driver.insertIfAbsent(intent)) !== true) throw new Error("UiContext intent refused")
  // Once inserted, even a timeout must leave the slot occupied. Never replay or roll back.
  const result = await driver.createOnly(intent)
  const owned = ownership(identity, result?.receipt)
  if (!isDeepStrictEqual(result, { operationId: intent.operationId, receipt: owned }))
    throw new Error("Unverified UiContext creation")
  if ((await driver.confirmIfCurrent(intent, owned)) !== true)
    throw new Error("UiContext intent changed")
  return owned
}

// Caller holds the PR lock. No default provider, name-based fallback or namespace delete.
export async function closeUiContext(review, reports, saved, driver) {
  const owned = ownership(reviewedIdentity(review, reports), saved)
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
