import { fileURLToPath } from "node:url"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

export default Alchemy.Stack(
  "EffectAuthUiPrivateUiContext",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    if (stage !== "private") throw new Error("Invalid private UiContext stage")
    // Access and the three dashboard-managed secrets must be configured first.
    const worker = yield* Cloudflare.Worker("PrivateUiContext", {
      name: "effect-auth-ui-uicontext-private",
      main: fileURLToPath(new URL("./worker.js", import.meta.url)),
      env: {
        HOST: "effect-auth-ui-uicontext-private.andresdavid.workers.dev",
        STAGE: "main",
        DB: Cloudflare.DurableObject("Sandbox", { storage: "sqlite" }),
        THROTTLE: Cloudflare.RateLimit("THROTTLE", {
          namespaceId: 710242,
          simple: { limit: 60, period: 60 },
        }),
      },
      compatibility: { date: "2026-10-01", flags: ["nodejs_compat"] },
      workersDev: { enabled: true, previewsEnabled: false },
    })
    return { id: worker.workerId }
  }),
)
