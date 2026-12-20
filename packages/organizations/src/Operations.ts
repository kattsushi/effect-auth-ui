import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as SqlClient from "effect/sql/SqlClient"
import * as Membership from "./Membership.js"
import * as Invitations from "./Invitations.js"
import * as Search from "./Search.js"
import * as RoleEditor from "./RoleEditor.js"

/** Install membership and invitations atomically. */
export const initialize = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.withTransaction(Effect.andThen(Membership.initialize, Invitations.initialize))
})

export const initializeRoleEditor = RoleEditor.initialize

export const make = <E, R, ActiveError = unknown, EmailError = unknown>(
  input: Membership.Options<E, R, ActiveError> & {
    readonly verifiedEmail?: (id: SubjectId) => Effect.Effect<string | null, EmailError>
    readonly roleEditor?: RoleEditor.Config
  },
) =>
  Effect.gen(function* () {
    const { loadRoles, ...editor } = yield* RoleEditor.make(input)
    const options = { ...input, loadRoles }
    return {
      ...editor,
      ...(yield* Invitations.make(options)),
      ...(yield* Membership.make(options)),
      ...(yield* Search.make(options)),
    }
  })
