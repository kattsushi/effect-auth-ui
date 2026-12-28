import { fileURLToPath } from "node:url"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

// Bootstrap only: the parent denies every request; PRs use native previews.
export default Alchemy.Stack(
  "EffectAuthUiPublicUiContext",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    if (stage !== "main") throw new Error("Invalid public UiContext stage")
    const worker = yield* Cloudflare.Worker("PublicUiContextParent", {
      name: "effect-auth-ui-uicontext-main",
      main: fileURLToPath(new URL("../private-uicontext/closed.js", import.meta.url)),
      compatibility: { date: "2026-10-01", flags: ["nodejs_compat"] },
      workersDev: { enabled: true, previewsEnabled: true },
    })
    return { id: worker.workerId }
  }),
)
