import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Organizations from "./Organizations.js"
import { SubjectId, type SessionId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import type * as SqlError from "effect/sql/SqlError"
import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"

export const error = (reason: Organizations.Error["reason"]) => new Organizations.Error({ reason })
export const unavailable = () => error("Unavailable")

export const organization = (row: Readonly<Record<string, unknown>>) =>
  Schema.decodeUnknownEffect(Organizations.Organization)({
    organizationId: row["id"],
    name: row["name"],
    ...(row["slug"] === null ? {} : { slug: row["slug"] }),
  }).pipe(Effect.mapError(unavailable))

type AccessError = Authorization.PermissionDenied | Authorization.AuthorizationUnavailable
type StorageError = SqlError.SqlError | Organizations.Error

export type Identity<E, R, ActiveError = unknown> = {
  readonly requireSession: Effect.Effect<
    { readonly subjectId: SubjectId; readonly sessionId: SessionId },
    E,
    R
  >
  readonly isActive: (id: SubjectId) => Effect.Effect<boolean, ActiveError>
  readonly globalAuthorization?: Layer.Layer<Authorization.Service>
}

export const guard = <E, R, ActiveError>({
  requireSession,
  isActive,
}: Identity<E, R, ActiveError>) =>
  Effect.gen(function* () {
    type Session = Effect.Success<typeof requireSession>
    const sql = yield* SqlClient.SqlClient
    const active = (id: SubjectId) => isActive(id).pipe(Effect.mapError(unavailable))
    const actor = Effect.gen(function* () {
      const session = yield* requireSession
      if (!(yield* active(session.subjectId))) return yield* error("InactiveSubject")
      return session
    })
    const locked = <A, F extends StorageError | AccessError>(
      operation: (session: Session) => Effect.Effect<A, F>,
    ) =>
      Effect.gen(function* () {
        const session = yield* requireSession
        return yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (!(yield* TransactionGuard.acquire(sql))) return yield* unavailable()
              if (!(yield* active(session.subjectId))) return yield* error("InactiveSubject")
              return yield* operation(session)
            }),
          )
          .pipe(Effect.catchTag("SqlError", () => Effect.fail(unavailable())))
      })
    return { sql, actor, locked, active }
  })
