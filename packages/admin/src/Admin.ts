import type { SessionId, SubjectId } from "@effect-auth-ui/core/Identity"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Directory from "./Directory.js"
import { type DirectoryUnavailable, type Projection, User } from "./Directory.js"
import { authorize, pageSize, type Identity } from "./internal.js"

export { DirectoryUnavailable, makeUserSchema, User } from "./Directory.js"

export interface Session {
  readonly sessionId: SessionId
  readonly issuedAt: DateTime.Utc
  readonly expiresAt: DateTime.Utc
  readonly absoluteExpiresAt: DateTime.Utc
}

type SessionUnavailable = { readonly _tag: "SessionUnavailable" }

type SessionWriteFailure =
  | SessionUnavailable
  | { readonly _tag: "CommitDiscarded" }
  | { readonly _tag: "CommitPending" }

export interface SessionSource {
  readonly list: (input: {
    readonly subjectId: SubjectId
    readonly now: DateTime.Utc
    readonly limit: number
    readonly cursor?: string
  }) => Effect.Effect<
    { readonly sessions: ReadonlyArray<Session>; readonly nextCursor?: string },
    SessionUnavailable
  >
  readonly revoke: (input: {
    readonly subjectId: SubjectId
    readonly sessionId: SessionId
  }) => Effect.Effect<void, SessionWriteFailure>
  /** Read and atomically advance the target's current revision; do not retry stale writes. */
  readonly revokeAll: (
    subjectId: SubjectId,
  ) => Effect.Effect<
    void,
    DirectoryUnavailable | SessionWriteFailure | { readonly _tag: "StaleAuthentication" }
  >
}

/** Directory and session services from the same account. */
export interface Source<Detail extends Identity = User, Summary extends Identity = Detail>
  extends Directory.Source<Detail, Summary>, SessionSource {}

type Options<E, R, D extends Identity, S extends Identity> = Directory.Options<E, R, D, S> & {
  readonly source: SessionSource
}

/** Bind a request's live requireSession Effect, not a cached identity or an actor from the payload. */
export function make<E, R>(
  requireSession: Effect.Effect<Identity, E, R>,
  source: Source,
): ReturnType<typeof build<E, R, User, User>>
export function make<E, R, D extends Identity>(
  options: Options<E, R, D, D> & { readonly searchSchema?: never },
): ReturnType<typeof build<E, R, D, D>>
export function make<E, R, D extends Identity, S extends Identity>(
  options: Options<E, R, D, S> & { readonly searchSchema: Projection<S> },
): ReturnType<typeof build<E, R, D, S>>
export function make<E, R, D extends Identity, S extends Identity>(
  ...args:
    | [Effect.Effect<Identity, E, R>, Source]
    | [Options<E, R, D, S> & { readonly searchSchema?: Projection<S> }]
) {
  if (args.length === 2) return build(args[0], args[1], User, User)
  const { requireSession, source, userSchema, searchSchema } = args[0]
  return build<E, R, D, S | D>(requireSession, source, userSchema, searchSchema ?? userSchema)
}

const build = <E, R, D extends Identity, S extends Identity>(
  requireSession: Effect.Effect<Identity, E, R>,
  source: Source<D, S>,
  detail: Projection<D>,
  summary: Projection<S>,
) => {
  return {
    ...Directory.make({ requireSession, source, userSchema: detail, searchSchema: summary }),
    ...makeSessions(requireSession, source),
  }
}

export const makeSessions = <E, R>(
  requireSession: Effect.Effect<Identity, E, R>,
  source: SessionSource,
) => {
  return {
    listSessions: (subjectId: SubjectId, cursor?: string) =>
      Effect.gen(function* () {
        yield* authorize(requireSession, "sessions.read")
        const now = yield* DateTime.now
        const page = yield* source.list({
          subjectId,
          now,
          limit: pageSize,
          ...(cursor === undefined ? {} : { cursor }),
        })
        return {
          sessions: Array.map(
            page.sessions,
            ({ sessionId, issuedAt, expiresAt, absoluteExpiresAt }) => ({
              sessionId,
              issuedAt,
              expiresAt,
              absoluteExpiresAt,
            }),
          ),
          ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
        }
      }),
    revokeSession: (subjectId: SubjectId, sessionId: SessionId) =>
      Effect.gen(function* () {
        yield* authorize(requireSession, "sessions.revoke")
        yield* source.revoke({ subjectId, sessionId })
      }),
    revokeAllSessions: (subjectId: SubjectId) =>
      Effect.gen(function* () {
        yield* authorize(requireSession, "sessions.revokeAll")
        yield* source.revokeAll(subjectId)
      }),
  }
}
