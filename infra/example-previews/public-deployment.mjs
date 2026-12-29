import { isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { readAssets, uploadAssets } from "@alchemy.run/cloudflare/Workers/Assets"
import {
  createPreviewDeployment,
  getPreview,
  getPreviewDeployment,
} from "@distilled.cloud/cloudflare/workers"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { rolldown } from "rolldown"
import { matchesPublicParent } from "./evidence.mjs"
import { previewTargets } from "./index.mjs"

const parent = "effect-auth-ui-uicontext-main"
const tag = "alchemy:v1"
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value)
const secret = (value) => (Redacted.isRedacted(value) ? Redacted.value(value) : undefined)
const invalid = () => new Error("Invalid UiContext deployment")
const unverified = () => new Error("Unverified UiContext deployment")

async function bundle() {
  const build = await rolldown({
    input: fileURLToPath(new URL("../workers/public-uicontext.ts", import.meta.url)),
    platform: "neutral",
    external: /^(node|cloudflare):/,
    resolve: { conditionNames: ["workerd", "worker", "browser", "import", "default"] },
    onwarn(warning, warn) {
      if (warning.code === "UNRESOLVED_IMPORT") throw invalid()
      warn(warning)
    },
  })
  try {
    const { output } = await build.generate({ format: "esm", codeSplitting: false, minify: true })
    const [chunk] = output
    if (
      output.length !== 1 ||
      chunk.type !== "chunk" ||
      !chunk.exports.includes("Sandbox") ||
      !chunk.exports.includes("default")
    )
      throw invalid()
    return new File([chunk.code], "worker.js", { type: "application/javascript+module" })
  } finally {
    await build.close()
  }
}

// Never propagate request bodies, upload tokens or provider diagnostics to the caller.
const guarded = (operation) => Effect.catchCause(operation, () => Effect.fail(unverified()))

const immutable = (value) => id(value) && !/^(latest$|pr-)/i.test(value)

function matches(row, previewId, stage) {
  return (
    immutable(row?.id) &&
    row.migrationTag === tag &&
    (row.previewId === undefined || row.previewId === previewId) &&
    (row.previewName === undefined || row.previewName === stage)
  )
}

// Only scoped reads can corroborate omitted echoes. null expects an empty preview;
// discovery without an expected ID is for the digest-pinned confirmation only.
export const verifyPublicDeployment = Effect.fn("UiContext.verifyDeployment")(
  function* (request, stage, expected) {
    const { previewId } = request
    if (!immutable(previewId)) return yield* Effect.fail(invalid())
    const latest = yield* guarded(
      getPreviewDeployment({ ...request, deploymentId: "latest" }).pipe(
        Effect.catchTag("PreviewDeploymentNotFound", () => Effect.succeed(null)),
      ),
    )
    if (latest === null && expected === null) return null
    if (!matches(latest, previewId, stage) || (expected !== undefined && latest.id !== expected))
      return yield* Effect.fail(unverified())
    const exact = yield* guarded(getPreviewDeployment({ ...request, deploymentId: latest.id }))
    if (!matches(exact, previewId, stage) || exact.id !== latest.id)
      return yield* Effect.fail(unverified())
    return latest.id
  },
)

export function validPublicDeploymentInputs({
  directory,
  throttleNamespaceId,
  siteKey,
  turnstileSecret,
  ipSalt,
}) {
  const token = secret(turnstileSecret)
  const salt = secret(ipSalt)
  return (
    typeof directory === "string" &&
    isAbsolute(directory) &&
    Number.isSafeInteger(throttleNamespaceId) &&
    throttleNamespaceId >= 1 &&
    typeof siteKey === "string" &&
    /^[a-zA-Z0-9_-]{1,100}$/.test(siteKey) &&
    typeof token === "string" &&
    token.trim().length > 0 &&
    typeof salt === "string" &&
    salt.trim().length >= 32
  )
}

// Trusted caller supplies a freshly checked, owned Preview and an isolated staging directory.
export const deployPublicUiContext = Effect.fn("UiContext.deploy")(function* (input) {
  const { accountId, previewId, stage, label, host, previousDeploymentId, ...runtime } = input
  const targets = yield* Effect.try({ try: () => previewTargets(stage, label), catch: invalid })
  const target = targets.find((item) => item.example === "uicontext")
  if (
    !target ||
    target.host !== host ||
    !id(accountId) ||
    !immutable(previewId) ||
    (previousDeploymentId !== null && !immutable(previousDeploymentId)) ||
    !validPublicDeploymentInputs(runtime)
  )
    return yield* Effect.fail(invalid())

  const { directory, throttleNamespaceId, siteKey, turnstileSecret, ipSalt } = runtime
  const token = secret(turnstileSecret)
  const salt = secret(ipSalt)
  const request = { accountId, workerId: parent, previewId }
  // The lookup accepts names too. Only the provider can confirm a canonical ID.
  const preview = yield* guarded(getPreview(request))
  if (
    preview?.id !== previewId ||
    preview.name !== stage ||
    preview.slug !== stage ||
    !matchesPublicParent(preview, parent, target.host)
  )
    return yield* Effect.fail(unverified())

  const scoped = { ...request, workerId: input.workerId ?? parent }
  const latest = yield* verifyPublicDeployment(scoped, stage, previousDeploymentId)

  const file = yield* Effect.tryPromise({ try: bundle, catch: invalid })
  const config = { runWorkerFirst: true, htmlHandling: "none", notFoundHandling: "none" }
  const assets = yield* guarded(readAssets({ directory, ...config }))
  const { jwt } = yield* guarded(
    uploadAssets(accountId, parent, assets, { note: () => Effect.void }),
  )
  const result = yield* guarded(
    createPreviewDeployment({
      ...request,
      files: [file],
      metadata: {
        mainModule: file.name,
        compatibilityDate: "2026-10-01",
        compatibilityFlags: ["nodejs_compat"],
        assets: { jwt, config },
        ...(latest === null && { migrations: { new_tag: tag, new_sqlite_classes: ["Sandbox"] } }),
        env: {
          ASSETS: { type: "assets" },
          DB: { type: "durable_object_namespace", class_name: "Sandbox" },
          THROTTLE: {
            type: "ratelimit",
            namespace_id: String(throttleNamespaceId),
            simple: { limit: 60, period: 60 },
          },
          HOST: { type: "plain_text", text: target.host },
          STAGE: { type: "plain_text", text: target.stage },
          SITE_KEY: { type: "plain_text", text: siteKey },
          TURNSTILE_SECRET: { type: "secret_text", text: token },
          IP_SALT: { type: "secret_text", text: salt },
        },
      },
    }),
  )
  if (!matches(result, previewId, stage) || result.id === previousDeploymentId)
    return yield* Effect.fail(unverified())
  yield* verifyPublicDeployment(scoped, stage, result.id)
  return { deploymentId: result.id }
})
