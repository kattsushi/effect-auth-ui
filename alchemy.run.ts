import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as RemovalPolicy from "alchemy/RemovalPolicy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

const integration = "effect-auth-ui-main"

export function destination(stage: string) {
  if (stage === "main") return { name: integration }
  if (stage === "prod") return { name: "effect-auth-ui-prod" }
  if (/^pr-[1-9][0-9]{0,14}$/.test(stage)) return { preview: { of: integration, name: stage } }
  throw new Error("Invalid stage")
}

export default Alchemy.Stack(
  "EffectAuthUi",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack
    const target = destination(stage)
    // CI built these files without deployment credentials. Do not run a second build here.
    const directory = yield* Config.String("EAU_SITE")
    const site = yield* Cloudflare.Worker("Docs", {
      ...target,
      assets: { directory, htmlHandling: "auto-trailing-slash", notFoundHandling: "none" },
    }).pipe(RemovalPolicy.retain(Effect.succeed(!target.preview)))
    return { url: site.url }
  }),
)
