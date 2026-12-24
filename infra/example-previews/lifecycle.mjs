import { previewTargets, selectChanges } from "./index.mjs"

const valid = (value) => typeof value === "string" && value.trim().length > 0
const fields = ["host", "workerId", "previewId", "namespaceId"]

function receipt(target, item) {
  if (
    item?.host !== target.host ||
    item.workerId !== target.workerId ||
    !fields.every((key) => valid(item[key]))
  )
    throw new Error("Unowned preview")
  return Object.freeze(Object.fromEntries(fields.map((key) => [key, item[key]])))
}

// Only trusted control-plane code can provide this driver. No provider is wired.
export async function prepare(stage, label, reports, driver) {
  const selected = selectChanges(previewTargets(stage, label), reports)
  const plans = []
  for (const target of selected) {
    const parent = `effect-auth-ui-${target.example}-main`
    const proof = await driver.protection({ ...target, parent })
    if (
      proof?.verified !== true ||
      !valid(proof.workerId) ||
      !valid(proof.audience) ||
      proof.destination?.type !== "preview_worker" ||
      proof.destination.worker_id !== proof.workerId ||
      plans.some((plan) => plan.workerId === proof.workerId)
    )
      throw new Error("Unverified preview protection")
    const plan = Object.freeze({
      ...target,
      parent,
      workerId: proof.workerId,
      audience: proof.audience,
      runWorkerFirst: true,
      storage: "sqlite",
    })
    if ((await driver.find(plan)) !== undefined) throw new Error("Unowned existing preview")
    plans.push(plan)
  }
  const created = []
  try {
    for (const plan of plans) {
      const item = receipt(plan, await driver.createOnly(plan))
      created.push(item)
      if (
        created.some((other) => other !== item && other.namespaceId === item.namespaceId) ||
        (await driver.isolated(item)) !== true
      )
        throw new Error("Namespace isolation not verified")
    }
    return Object.freeze(created)
  } catch (error) {
    try {
      await close(stage, label, created, driver)
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Cleanup incomplete", { cause: error })
    }
    throw error
  }
}

// Receipts must come from trusted state, never the PR build or issue comment.
export async function close(stage, label, owned, driver) {
  const targets = previewTargets(stage, label)
  const pending = []
  const seen = new Set()
  for (const item of owned) {
    const target = targets.find((t) => t.host === item.host)
    if (!target || seen.has(item.host)) throw new Error("Unowned preview")
    seen.add(item.host)
    const id = receipt({ host: target.host, workerId: item.workerId }, item)
    const live = await driver.find(id)
    if (live !== undefined && fields.some((key) => live?.[key] !== id[key]))
      throw new Error("Unowned preview")
    pending.push({ id, exists: live !== undefined })
  }
  const failures = []
  for (const { id, exists } of pending) {
    try {
      if (exists) await driver.removeById(id)
      if (
        (await driver.find(id)) !== undefined ||
        (await driver.namespaceExists(id.namespaceId)) !== false
      )
        throw new Error("Preview resources remain")
    } catch (error) {
      failures.push(error)
    }
  }
  if (failures.length) throw new AggregateError(failures, "Cleanup incomplete")
}
