import { fileURLToPath } from "node:url"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

// Bootstrap only: no example code, assets, credentials, or database in the first upload.
export default Alchemy.Stack(
  "EffectAuthUiPrivateEffectcn",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    if (stage !== "private") throw new Error("Invalid private effectcn stage")
    const worker = yield* Cloudflare.Worker("PrivateEffectcn", {
      name: "effect-auth-ui-effectcn-private",
      main: fileURLToPath(new URL("../private-uicontext/closed.js", import.meta.url)),
      compatibility: { date: "2026-10-01", flags: ["nodejs_compat"] },
      workersDev: { enabled: true, previewsEnabled: false },
    })
    return { id: worker.workerId }
  }),
)
