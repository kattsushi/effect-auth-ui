import type { DurableObjectStorage } from "@cloudflare/workers-types"
import * as Effect from "effect/Effect"
import type { DemoPlan } from "./config.ts"

type Action = "register" | "login"
// Construct these facts on the server, never from client assertions or Content-Length alone.
interface Facts {
  readonly method: string
  readonly host: string
  readonly origin: string
  readonly action: Action
  readonly bytes: number
  readonly ipKey: string
  readonly edgeAllowed: boolean
  readonly accessVerified: boolean
}
interface Challenge {
  readonly success: boolean
  readonly hostname: string
  readonly action: string
}

/** Only the trusted gateway calls Siteverify; only the object's internal API reserves slots. */
export const admit = Effect.fn("Demo.admit")(
  function* (
    policy: DemoPlan,
    host: string,
    request: Facts,
    verify: () => Promise<Challenge>,
    reserve: (action: Action, key: string) => Promise<boolean>,
  ) {
    if (request.method !== "POST") return 405
    if (!Number.isSafeInteger(request.bytes) || request.bytes < 0 || request.bytes > 16384)
      return 413
    const { action, ipKey } = request
    if (
      !host ||
      (policy.worker.domain !== undefined && policy.worker.domain !== host) ||
      host !== request.host ||
      request.origin !== `https://${host}` ||
      (action !== "register" && action !== "login") ||
      !/^[a-f0-9]{64}$/.test(ipKey) ||
      (policy.requireAccess && request.accessVerified !== true)
    )
      return 403
    if (request.edgeAllowed !== true) return 429
    const result = yield* Effect.tryPromise(verify)
    if (result.success !== true || result.hostname !== host || result.action !== action) return 403
    return (yield* Effect.tryPromise(() => reserve(action, ipKey))) === true ? 200 : 429
  },
  Effect.orElseSucceed(() => 503 as const),
)

const day = 86400
// One object per app and stage. Keep the lifetime cap until the entire dataset is reset.
export function makeQuota(
  policy: DemoPlan,
  storage: Pick<DurableObjectStorage, "sql" | "transactionSync">,
) {
  const { sql } = storage
  sql.exec(
    "CREATE TABLE IF NOT EXISTS demo_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER)",
  )
  sql.exec("CREATE INDEX IF NOT EXISTS demo_expiry ON demo_limits(expires)")
  return (action: Action, ipKey: string, seconds: number) =>
    storage.transactionSync(() => {
      if (
        !Number.isSafeInteger(seconds) ||
        seconds < 0 ||
        !ipKey ||
        (action !== "register" && action !== "login")
      )
        return false
      const expires = (period: number) => seconds - (seconds % period) + period
      const buckets: Array<[string, number, number | null]> = [
        ["attempts", policy.dailyAttempts, expires(day)],
      ]
      if (action === "register") {
        buckets.push(
          ["total", policy.maxAccounts, null],
          ["daily", policy.dailyRegistrations, expires(day)],
          [`register:${ipKey}`, policy.registrationsPerHour, expires(3600)],
        )
      } else buckets.push([`login:${ipKey}`, policy.loginsPerMinute, expires(60)])
      for (const [key, limit] of buckets) {
        const [row] = sql
          .exec<{ count: number }>(
            "SELECT count FROM demo_limits WHERE key=? AND (expires IS NULL OR expires>?)",
            key,
            seconds,
          )
          .toArray()
        if (row && row.count >= limit) return false
      }
      sql.exec("DELETE FROM demo_limits WHERE expires<=?", seconds)
      for (const [key, , end] of buckets)
        sql.exec(
          "INSERT INTO demo_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",
          key,
          end,
        )
      return true
    })
}
