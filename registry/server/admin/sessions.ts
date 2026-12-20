import * as Admin from "@effect-auth-ui/admin"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import type * as Sessions from "@yielded/auth/Sessions"
import * as Effect from "effect/Effect"

export interface SessionSource {
  readonly revision: (
    id: SubjectId,
  ) => Effect.Effect<Sessions.SecurityRevision, Admin.DirectoryUnavailable>
  readonly repository: Sessions.SessionRepository
  readonly persistence: Pick<Sessions.StatefulSessionPersistence<unknown>, "revoke" | "revokeAll">
}

// Use services and the authoritative security revision from the same account.
export const sessionSource = (source: SessionSource): Admin.SessionSource => ({
  list: (input) => source.repository.list(input),
  revoke: (input) =>
    Effect.gen(function* () {
      const commit = yield* source.persistence.revoke(input, (_, journal) =>
        journal.prepare(undefined),
      )
      yield* commit.read
    }),
  revokeAll: (subjectId) =>
    Effect.gen(function* () {
      const expectedSecurityRevision = yield* source.revision(subjectId)
      const commit = yield* source.persistence.revokeAll(
        { subjectId, expectedSecurityRevision },
        (_, journal) => journal.prepare(undefined),
      )
      yield* commit.read
    }),
})

export const makeSessions = <E, R>(
  requireSession: Effect.Effect<{ readonly subjectId: SubjectId }, E, R>,
  source: SessionSource,
) => Admin.makeSessions(requireSession, sessionSource(source))
