import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Effect from "effect/Effect"
import { error, guard, organization, type Identity } from "./guard.js"

export const make = <E, R, ActiveError = unknown>(input: Identity<E, R, ActiveError>) =>
  Effect.gen(function* () {
    const { globalAuthorization } = input
    const { sql, locked } = yield* guard(input)
    const search = (query: string) =>
      locked((session) =>
        Effect.gen(function* () {
          const permission = { scope: { _tag: "Global" }, action: "organizations.search" } as const
          if (!globalAuthorization)
            return yield* new Authorization.PermissionDenied({
              subjectId: session.subjectId,
              permission,
            })
          yield* Authorization.requirePermission(session.subjectId, permission).pipe(
            Effect.provide(globalAuthorization),
          )
          const term = query.trim()
          if (!term || term.length > 120 || term.includes("\0")) return yield* error("InvalidInput")
          const pattern = `%${term.replaceAll(/[!%_]/gu, "!$&")}%`
          const rows = yield* sql`SELECT id, name, slug FROM eau_organizations
            WHERE id = ${term} OR lower(name) LIKE lower(${pattern}) ESCAPE '!'
            ORDER BY CASE WHEN id = ${term} THEN 0 ELSE 1 END, name, id LIMIT 25`
          return yield* Effect.forEach(rows, organization)
        }),
      )
    return { search }
  })
