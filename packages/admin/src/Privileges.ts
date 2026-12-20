import type { DirectoryUnavailable } from "./Directory.js"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Layer from "effect/Layer"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"

export class LastAdministrator extends Schema.TaggedError<
  LastAdministrator,
  { readonly brand: unique symbol }
>()("LastAdministrator", {}) {}
export class InactiveSubject extends Schema.TaggedError<
  InactiveSubject,
  { readonly brand: unique symbol }
>()("InactiveSubject", {}) {}

const unavailable = () => new Authorization.AuthorizationUnavailable()

/** Install empty tables. Provision the first administrator out of band. */
export const initialize = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* TransactionGuard.initialize(sql)
      yield* sql`CREATE TABLE IF NOT EXISTS eau_global_admins (subject_id TEXT NOT NULL PRIMARY KEY)`
    }),
  )
})

/** Use a live request session and an authoritative lookup against the same directory. */
export const make = <E, R>({
  requireSession,
  isActive,
  check,
}: {
  readonly check: (
    id: SubjectId,
    permission: Authorization.Permission,
  ) => Effect.Effect<boolean, Authorization.AuthorizationUnavailable>
  readonly requireSession: Effect.Effect<{ readonly subjectId: SubjectId }, E, R>
  readonly isActive: (subjectId: SubjectId) => Effect.Effect<boolean, DirectoryUnavailable>
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const assigned = (id: SubjectId) =>
      sql`SELECT 1 FROM eau_global_admins WHERE subject_id = ${id}`.pipe(
        Effect.map((rows) => rows.length === 1),
        Effect.mapError(unavailable),
      )
    const authorization = Layer.succeed(Authorization.Service, {
      check: (id, permission) =>
        Effect.gen(function* () {
          if (permission.scope._tag !== "Global" || permission.action.includes(":")) return false
          if (!(yield* assigned(id))) return false
          if (!(yield* isActive(id).pipe(Effect.mapError(unavailable)))) return false
          return yield* check(id, permission)
        }),
    })
    const authorize = (id: SubjectId) =>
      Authorization.requirePermission(id, {
        scope: { _tag: "Global" },
        action: "admins.manage",
      }).pipe(Effect.provide(authorization))
    const change = (target: SubjectId, operation: "grant" | "revoke") =>
      Effect.gen(function* () {
        const actor = yield* requireSession
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // All writers lock the same row before reading roles, including the actor's.
              if (!(yield* TransactionGuard.acquire(sql))) return yield* unavailable()
              yield* authorize(actor.subjectId)
              if (operation === "grant") {
                if (!(yield* isActive(target))) return yield* new InactiveSubject()
                yield* sql`INSERT INTO eau_global_admins (subject_id) VALUES (${target}) ON CONFLICT (subject_id) DO NOTHING`
                return
              }
              // A different active actor is already a surviving administrator.
              if (actor.subjectId === target) {
                const others =
                  yield* sql`SELECT subject_id AS id FROM eau_global_admins WHERE subject_id <> ${target}`
                let survivor = false
                for (const row of others) {
                  const id = yield* Schema.decodeUnknownEffect(SubjectId)(row["id"]).pipe(
                    Effect.mapError(unavailable),
                  )
                  if (yield* isActive(id)) {
                    survivor = true
                    break
                  }
                }
                if (!survivor) return yield* new LastAdministrator()
              }
              yield* sql`DELETE FROM eau_global_admins WHERE subject_id = ${target}`
            }),
          )
          .pipe(Effect.catchTag("SqlError", () => Effect.fail(unavailable())))
      })
    return {
      authorization,
      isGranted: (id: SubjectId) =>
        Effect.gen(function* () {
          const actor = yield* requireSession
          yield* authorize(actor.subjectId)
          return yield* assigned(id)
        }),
      grant: (id: SubjectId) => change(id, "grant"),
      revoke: (id: SubjectId) => change(id, "revoke"),
    }
  })
