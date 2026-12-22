import type * as Cloudflare from "@alchemy.run/cloudflare"
import * as Config from "effect/Config"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

class InvalidDemoConfig extends Data.TaggedError("InvalidDemoConfig")<{
  readonly message: string
}> {}

function target(name: string, stage: string, domain?: string) {
  if (stage !== "main") return { preview: { of: name, name: stage } }
  if (domain) return { name, domain, workersDev: false }
  return { name, workersDev: { enabled: true, previewsEnabled: false } }
}

const limit = (maximum: number) =>
  Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum })))
const settings = Schema.fromJsonString(
  Schema.Struct({
    domain: Schema.optionalKey(
      Schema.String.check(
        Schema.isMaxLength(243),
        Schema.isPattern(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/),
      ),
    ),
    registrationsPerHour: limit(3),
    loginsPerMinute: limit(5),
    dailyRegistrations: limit(100),
    dailyAttempts: limit(300),
    maxAccounts: limit(500),
    retentionDays: limit(7),
  }),
)

// Data only. No resource constructors or runtime switches in the live Docs stack.
export const demoPlan = Effect.fn("Demo.plan")(function* (
  stage: string,
  app: "effectcn" | "uicontext",
) {
  const preview = stage !== "main"
  if (preview && !/^pr-[1-9][0-9]{0,14}$/.test(stage))
    return yield* new InvalidDemoConfig({ message: "Invalid demo stage" })
  const raw = yield* Config.String("EAU_DEMO_POLICY").pipe(Config.withDefault("{}"))
  const input = yield* Schema.decodeEffect(settings, { onExcessProperty: "error" })(raw)
  const dailyRegistrations = input.dailyRegistrations ?? 100
  const dailyAttempts = input.dailyAttempts ?? 300
  const maxAccounts = input.maxAccounts ?? 500
  if (dailyRegistrations > Math.min(dailyAttempts, maxAccounts))
    return yield* new InvalidDemoConfig({ message: "Registration budget exceeds capacity" })
  const name = `effect-auth-ui-${app}-main`
  const worker = target(
    name,
    stage,
    input.domain ? `${app}.${input.domain}` : undefined,
  ) satisfies Pick<Cloudflare.WorkerProps, "name" | "preview" | "domain" | "workersDev">
  return {
    deploy: false,
    plan: "free",
    mail: false,
    requireAccess: preview,
    worker,
    dailyRegistrations,
    dailyAttempts,
    maxAccounts,
    registrationsPerHour: input.registrationsPerHour ?? 3,
    loginsPerMinute: input.loginsPerMinute ?? 5,
    retentionDays: input.retentionDays ?? 7,
  } as const
})
export type DemoPlan = Effect.Success<ReturnType<typeof demoPlan>>
