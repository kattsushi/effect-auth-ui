import { listNamespaces } from "@distilled.cloud/cloudflare/durable-objects"
import { getBetaWorker, getPreview } from "@distilled.cloud/cloudflare/workers"
import { getAccessApplicationForAccount } from "@distilled.cloud/cloudflare/zero-trust"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { previewTargets } from "./index.mjs"

const cloudflare = { getBetaWorker, getPreview, getAccessApplicationForAccount, listNamespaces }
const missing = Symbol("PreviewNotFound")
const valid = (value) => typeof value === "string" && value.length > 0 && value.trim() === value
const reject = (reason) => Effect.fail(new Error(`Unverified ${reason}`))

// A partial listing cannot establish uniqueness or disappearance.
const inventory = Effect.fn("Preview.inventory")(function* (
  api,
  { accountId, stage, example },
  previewId,
  previous,
  excludedId,
) {
  const parent = `effect-auth-ui-${example}-main`
  const seen = new Set()
  let pageSize
  let total
  let match
  for (let page = 1; ; page++) {
    const { result, resultInfo: info } = yield* api.listNamespaces({
      accountId,
      page,
      perPage: 100,
    })
    if (page === 1) {
      total = info?.totalCount
      pageSize = info?.perPage
    }
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      info?.totalCount !== total ||
      info.page !== page ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      info.perPage !== pageSize ||
      (info.totalPages != null && info.totalPages !== Math.ceil(total / pageSize)) ||
      !Array.isArray(result) ||
      info.count !== result.length ||
      result.length !== Math.min(pageSize, total - seen.size) ||
      (!result.length && total !== 0)
    )
      return yield* reject("namespace inventory")
    for (const row of result) {
      if (!valid(row?.id) || seen.has(row.id) || (row.preview != null && !valid(row.preview.id)))
        return yield* reject("namespace inventory")
      seen.add(row.id)
      if (excludedId) {
        if (!valid(row.script) || row.id === excludedId || (row.script === parent && !row.preview))
          return yield* reject("namespace identity")
        if (row.preview) {
          const names = [row.preview.name, row.preview.slug].filter((name) => name != null)
          if (
            row.preview.id === excludedId ||
            !names.length ||
            names.some((name) => !valid(name) || name === stage || name !== names[0])
          )
            return yield* reject("namespace identity")
        }
      }
      if (row.preview && row.script === parent) {
        const names = [row.preview.name, row.preview.slug].filter((value) => value != null)
        const sameId = row.preview.id === previewId
        if (names.some((name) => (name === stage) !== sameId))
          return yield* reject("namespace identity")
      }
      if (
        previous &&
        !previewId &&
        (row.id === previous.namespaceId || row.preview?.id === previous.previewId)
      )
        return yield* reject("namespace removal")
      if (previewId && row.preview?.id === previewId) {
        if (match) return yield* reject("namespace uniqueness")
        match = row
      }
    }
    if (seen.size === total) return match
  }
})

// Trusted configuration and persisted receipts only. This is not a protection proof.
const inspectWorker = Effect.fn("Preview.worker")(function* (config, previous, api) {
  const { accountId, workerId, stage, label, example } = config
  const target = yield* Effect.try({
    try: () => previewTargets(stage, label).find((item) => item.example === example),
    catch: () => new Error("Unverified target identity"),
  })
  if (
    !target ||
    ![accountId, workerId].every(valid) ||
    (previous !== undefined &&
      (previous?.host !== target.host ||
        previous.workerId !== workerId ||
        !valid(previous.previewId) ||
        !valid(previous.namespaceId)))
  )
    return yield* reject("target identity")
  const parent = `effect-auth-ui-${example}-main`
  const worker = yield* api.getBetaWorker({ accountId, workerId })
  if (worker.id !== workerId || worker.name !== parent) return yield* reject("worker identity")
  return { target, parent }
})

export const inspectTarget = Effect.fn("Preview.target")(function* (
  config,
  previous,
  api = cloudflare,
) {
  const { accountId, workerId, appId, audience } = config
  if (![appId, audience].every(valid)) return yield* reject("target identity")
  const verified = yield* inspectWorker(config, previous, api)
  const app = yield* api.getAccessApplicationForAccount({ accountId, appId })
  const destination = app.destinations?.[0]
  if (
    app.type !== "self_hosted" ||
    app.id !== appId ||
    app.aud !== audience ||
    !Array.isArray(app.destinations) ||
    app.destinations.length !== 1 ||
    destination?.type !== "preview_worker" ||
    destination.workerId !== workerId ||
    (destination.overrides != null &&
      (!Array.isArray(destination.overrides) || destination.overrides.length !== 0))
  )
    return yield* reject("Access destination")

  return verified
})

export const inspectPreview = Effect.fn("Preview.inspect")(function* (
  config,
  previous,
  api = cloudflare,
) {
  const verified = yield* inspectTarget(config, previous, api)
  return yield* readPreview(config, previous, api, verified)
})

// Initial discovery reports identity only; compare previewId with the create response.
// Cloudflare can omit worker_name. Only the exact trusted public origin can replace it.
export function matchesPublicParent({ workerName, urls }, parent, host) {
  if (workerName !== undefined && workerName !== parent) return false
  if (urls === undefined) return workerName === parent
  return Array.isArray(urls) && urls.length === 1 && urls[0] === `https://${host}`
}

export const inspectPublicUiContext = Effect.fn("Preview.publicUiContext")(function* (
  config,
  previous,
  api = cloudflare,
) {
  if (config.example !== "uicontext") return yield* reject("target identity")
  const verified = yield* inspectWorker(config, previous, api)
  return yield* readPreview(config, previous, api, verified, matchesPublicParent)
})

function previewLookup(api, accountId, workerId) {
  return (previewId) =>
    api
      .getPreview({ accountId, workerId, previewId })
      .pipe(
        Effect.catchTag("PreviewNotFound", (error) =>
          error.code === 10025 ? Effect.succeed(missing) : Effect.fail(error),
        ),
      )
}

// Distilled can classify a mixed error envelope or even a 503 as PreviewNotFound.
const strictMissing = (send) => async (url, init) => {
  const response = await send(url, { ...init, redirect: "error" })
  const { success, errors, result } = await response.clone().json()
  if (
    response.status !== 404 ||
    success !== false ||
    result != null ||
    !Array.isArray(errors) ||
    errors.length !== 1 ||
    errors[0]?.code !== 10025
  )
    throw Error("Unverified absence")
  return response
}

export const verifyEmptyRemoval = Effect.fn("Preview.emptyRemoval")(function* (config, previewId) {
  yield* inspectWorker(config, undefined, cloudflare)
  const lookup = previewLookup(cloudflare, config.accountId, config.workerId)
  for (const key of [config.stage, previewId]) {
    const result = yield* lookup(key).pipe(
      Effect.updateService(FetchHttpClient.Fetch, strictMissing),
    )
    if (result !== missing) return yield* reject("preview removal")
  }
  yield* inventory(cloudflare, config, undefined, undefined, previewId)
})

const readPreview = Effect.fn("Preview.read")(function* (
  config,
  previous,
  api,
  { target, parent },
  matchesParent = (preview, name) => preview.workerName === name,
) {
  const { accountId, workerId, stage } = config
  const lookup = previewLookup(api, accountId, workerId)
  const preview = yield* lookup(stage)
  if (preview === missing) {
    if (!previous) return { status: "not-found" }
    if ((yield* lookup(previous.previewId)) !== missing) return yield* reject("preview identity")
    yield* inventory(api, config, undefined, previous)
    return { status: "removed" }
  }
  if (
    !valid(preview?.id) ||
    preview.name !== stage ||
    preview.slug !== stage ||
    !matchesParent(preview, parent, target.host) ||
    (previous && previous.previewId !== preview.id)
  )
    return yield* reject("preview identity")
  const row = yield* inventory(api, config, preview.id, previous)
  if (
    row?.script !== parent ||
    row.class !== "Sandbox" ||
    row.useSqlite !== true ||
    row.dispatchNamespace != null
  )
    return yield* reject("SQLite namespace")
  if (previous && previous.namespaceId !== row.id) return yield* reject("namespace identity")
  return {
    status: "present",
    host: target.host,
    workerId,
    previewId: preview.id,
    namespaceId: row.id,
  }
})
