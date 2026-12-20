import type * as MutationHttp from "../account/mutation-http.ts"
import type * as Admin from "@effect-auth-ui/admin"
import * as AdminHttp from "./http.ts"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { makeDirectory, type Users } from "./directory.ts"
import { makePrivileges } from "./privileges.ts"
import { makeSessions, type SessionSource } from "./sessions.ts"

// Bind the live session Effect, never a subject supplied by the browser.
export const adminRoutes = <I, E extends { readonly _tag: string }, R>(
  http: MutationHttp.ProtectedHttp<I>,
  options: {
    readonly requireSession: Effect.Effect<{ readonly subjectId: SubjectId }, E, R>
    readonly isActive: (id: SubjectId) => Effect.Effect<boolean, Admin.DirectoryUnavailable>
    readonly users: Users
    readonly sessions: SessionSource
  },
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { requireSession, isActive, users, sessions } = options
      const roles = yield* makePrivileges(requireSession, isActive)
      return AdminHttp.routes(http, {
        users: {
          ...makeDirectory(requireSession, users),
          ...makeSessions(requireSession, sessions),
        },
        roles,
      })
    }),
  )
