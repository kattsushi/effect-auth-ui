import { protect } from "../private-uicontext/access.js"
import closed from "../private-uicontext/closed.js"

export const host = "effect-auth-ui-effectcn-private.andresdavid.workers.dev"

// Fixed private pilot only. Never accept a preview stage or a caller-supplied audience.
export function privateEffectcn(worker, assets) {
  const protectedWorker = protect(worker, assets)
  return {
    async fetch(request, env, ctx) {
      const audience = env?.ACCESS_AUD
      if (
        env?.HOST !== host ||
        env.STAGE !== "main" ||
        typeof audience !== "string" ||
        !audience.trim() ||
        audience.trim() !== audience
      )
        return closed.fetch()
      try {
        if (ctx?.access?.aud !== audience) return closed.fetch()
      } catch {
        return closed.fetch()
      }
      return protectedWorker.fetch(request, env, ctx)
    },
  }
}
