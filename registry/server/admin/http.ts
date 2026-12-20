import type * as Authorization from "@effect-auth-ui/core/Authorization"
import * as MutationHttp from "../account/mutation-http.ts"
import { Sessions } from "@yielded/auth"
import { SubjectId } from "@yielded/auth/Schema"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import type * as Admin from "@effect-auth-ui/admin"
import * as Directory from "@effect-auth-ui/admin/Directory"

type Identity = { readonly subjectId: SubjectId }

const Target = Schema.Struct({ subjectId: SubjectId })
type Failure = { readonly _tag: string }
type Policy = Layer.Layer<Authorization.Service>

const authorizedPost = <I>(http: MutationHttp.ProtectedHttp<I>, authorization: Policy) => {
  const admin = MutationHttp.post(http, "/auth/admin", ({ _tag }) => {
    switch (_tag) {
      case "InactiveSubject":
      case "NotFound":
        return { status: 404, error: "NotFound" }
      case "LastAdministrator":
        return { status: 409, error: _tag }
      default:
        return undefined
    }
  })
  return <A, E extends Failure, R>(
    name: string,
    schema: Schema.Decoder<A>,
    run: (body: A) => Effect.Effect<unknown, E, R>,
  ) => admin(name, schema, (body) => run(body).pipe(Effect.provide(authorization)))
}

const ok = Effect.as({ ok: true })

/** Omit the admin field unless the host explicitly binds a protected grant lookup. */
export const directoryRoutes = <I, E extends Failure, R, D extends Identity, S extends Identity>(
  http: MutationHttp.ProtectedHttp<I>,
  {
    users,
    authorization,
    isGranted,
  }: {
    readonly users: ReturnType<typeof Directory.make<E, R, D, S>>
    readonly authorization: Policy
    readonly isGranted?: (id: SubjectId) => Effect.Effect<boolean, Failure, R>
  },
) => {
  const post = authorizedPost(http, authorization)
  const page = users.pageUsers
  return HttpRouter.addAll([
    ...(page
      ? [
          post("page", Directory.PageQuery, (input) =>
            Effect.gen(function* () {
              const result = yield* page(input)
              if (!isGranted) return result
              const rows = yield* Effect.forEach(result.users, (user) =>
                isGranted(user.subjectId).pipe(Effect.map((admin) => ({ ...user, admin }))),
              )
              return { ...result, users: rows }
            }),
          ),
        ]
      : []),
    post("search", Schema.Struct({ query: Schema.String }), ({ query }) =>
      users.searchUsers(query).pipe(Effect.map((users) => ({ users }))),
    ),
    post("detail", Target, ({ subjectId }) =>
      Effect.gen(function* () {
        const user = yield* users.getUser(subjectId)
        if (user === null) return yield* Effect.fail({ _tag: "NotFound" })
        return isGranted ? { user, admin: yield* isGranted(subjectId) } : { user }
      }),
    ),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}

export const sessionRoutes = <I, E extends Failure, R>(
  http: MutationHttp.ProtectedHttp<I>,
  {
    sessions,
    authorization,
  }: {
    readonly sessions: ReturnType<typeof Admin.makeSessions<E, R>>
    readonly authorization: Policy
  },
) => {
  const post = authorizedPost(http, authorization)
  return HttpRouter.addAll([
    post(
      "sessions",
      Schema.Struct({
        subjectId: SubjectId,
        cursor: Schema.optionalKey(Schema.NonEmptyString),
      }),
      ({ subjectId, cursor }) =>
        sessions.listSessions(subjectId, cursor).pipe(
          Effect.map((page) => ({
            ...page,
            sessions: Array.map(page.sessions, (session) => ({
              sessionId: session.sessionId,
              issuedAt: DateTime.toEpochMillis(session.issuedAt),
              expiresAt: DateTime.toEpochMillis(session.expiresAt),
              absoluteExpiresAt: DateTime.toEpochMillis(session.absoluteExpiresAt),
            })),
          })),
        ),
    ),
    post(
      "revoke",
      Schema.Struct({ subjectId: SubjectId, sessionId: Sessions.SessionId }),
      ({ subjectId, sessionId }) => sessions.revokeSession(subjectId, sessionId).pipe(ok),
    ),
    post("revokeAll", Target, ({ subjectId }) => sessions.revokeAllSessions(subjectId).pipe(ok)),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}

/** Bind grant and revoke operations that authorize the live actor inside the write transaction. */
export const privilegeRoutes = <I, R>(
  http: MutationHttp.ProtectedHttp<I>,
  roles: {
    readonly authorization: Policy
    readonly grant: (id: SubjectId) => Effect.Effect<void, Failure, R>
    readonly revoke: (id: SubjectId) => Effect.Effect<void, Failure, R>
  },
) => {
  const post = authorizedPost(http, roles.authorization)
  return HttpRouter.addAll([
    post("grant", Target, ({ subjectId }) => roles.grant(subjectId).pipe(ok)),
    post("remove", Target, ({ subjectId }) => roles.revoke(subjectId).pipe(ok)),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}

/** Mount protected Admin operations bound to the same live session. */
export const routes = <
  I,
  E extends { readonly _tag: string },
  R,
  Detail extends Identity,
  Summary extends Identity,
>(
  http: MutationHttp.ProtectedHttp<I>,
  {
    users,
    roles,
  }: {
    readonly users: ReturnType<typeof Admin.make<E, R, Detail, Summary>>
    readonly roles: Parameters<typeof privilegeRoutes<I, R>>[1] & {
      readonly isGranted: (id: SubjectId) => Effect.Effect<boolean, Failure, R>
    }
  },
) => {
  const { authorization } = roles
  return Layer.mergeAll(
    directoryRoutes(http, { users, authorization, isGranted: (id) => roles.isGranted(id) }),
    sessionRoutes(http, { sessions: users, authorization }),
    privilegeRoutes(http, roles),
  )
}
