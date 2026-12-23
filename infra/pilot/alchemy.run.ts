import { fileURLToPath } from "node:url"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import { schedule } from "./schedule.ts"

export default Alchemy.Stack(
  "EffectAuthUiPrivatePilot",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    if (stage !== "pilot") throw new Error("Invalid pilot stage")
    const at = yield* Config.String("EAU_PILOT_AT")
    const crons = at === "off" ? [] : [schedule(at, Date.now())]
    const pilot = yield* Cloudflare.Worker("PrivatePilot", {
      name: "effect-auth-ui-uicontext-pilot",
      main: fileURLToPath(new URL("./worker.js", import.meta.url)),
      compatibility: { date: "2026-10-01", flags: ["nodejs_compat"] },
      workersDev: { enabled: false, previewsEnabled: false },
      observability: { enabled: true },
      crons,
      env: {
        DB: Cloudflare.DurableObject("Sandbox", { storage: "sqlite" }),
        HOST: "pilot.example.test",
        STAGE: "main",
        AT: at,
      },
    })
    return { id: pilot.workerId }
  }),
)
