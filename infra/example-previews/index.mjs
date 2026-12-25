import { protect } from "../private-uicontext/access.js"

const examples = ["effectcn", "uicontext"]

// Trusted control-plane inputs only. Inventory is also needed on close, even
// when the latest build was skipped or only partially completed.
export function previewTargets(stage, label) {
  if (
    typeof stage !== "string" ||
    !/^pr-[1-9][0-9]{0,14}$/.test(stage) ||
    typeof label !== "string" ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  )
    throw new Error("Invalid preview target")

  return examples.map((example) => ({
    example,
    stage,
    host: `${stage}-effect-auth-ui-${example}-main.${label}.workers.dev`,
    storageKey: `example-${example}-${stage}`,
  }))
}

// Pair the trusted inventory with parsed JSON, never with executable Nx output.
export function selectChanges(targets, reports) {
  const invalid = () => new Error("Invalid deployment-plan report")
  if (!Array.isArray(reports) || reports.length !== examples.length) throw invalid()
  const byExample = new Map()
  for (const report of reports) {
    if (
      !examples.includes(report?.example) ||
      byExample.has(report.example) ||
      Object.keys(report).length !== 3 ||
      typeof report.deploy !== "boolean" ||
      typeof report.hash !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(report.hash)
    )
      throw invalid()
    byExample.set(report.example, report)
  }
  return targets.flatMap((target) => {
    const { deploy, hash } = byExample.get(target.example)
    return deploy ? [{ ...target, hash }] : []
  })
}

const deny = () => new Response(null, { status: 403, headers: { "cache-control": "no-store" } })

// Only protect's successful callback can mark its freshly sanitized Request.
// A clone, an inbound request or a request from another preview has no authority.
const verified = new WeakMap()

export function hasPreviewAccess(request, host, preview) {
  const target = verified.get(request)
  return (
    target !== undefined &&
    target.host === host &&
    preview?.name === target.stage &&
    preview.of === `effect-auth-ui-${target.example}-main`
  )
}

// The adapter and assets are trusted imports, not request or artifact fields.
export function privatePreview(example, label, adapter, assets) {
  return {
    async fetch(request, env, ctx) {
      let target
      try {
        target = previewTargets(env.STAGE, label).find((item) => item.example === example)
        if (
          !target ||
          env.HOST !== target.host ||
          (request.headers.has("host") && request.headers.get("host") !== target.host) ||
          typeof env.ACCESS_AUD !== "string" ||
          !env.ACCESS_AUD.trim() ||
          ctx.access?.aud !== env.ACCESS_AUD
        )
          return deny()
      } catch {
        return deny()
      }
      const DB = {
        getByName(name) {
          if (name !== example) throw new Error("Invalid preview database")
          return env.DB.getByName(target.storageKey)
        },
      }
      const guarded = protect(
        {
          async fetch(clean, bindings) {
            verified.set(clean, target)
            try {
              return await adapter.fetch(clean, bindings)
            } finally {
              verified.delete(clean)
            }
          },
        },
        assets,
      )
      return guarded.fetch(request, { ...env, DB }, ctx)
    },
  }
}
