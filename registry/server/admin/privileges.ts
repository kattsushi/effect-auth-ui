import type { DirectoryUnavailable } from "@effect-auth-ui/admin/Directory"
import * as Privileges from "@effect-auth-ui/admin/Privileges"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Qadi from "@qadi/core"
import * as Layer from "effect/Layer"
import * as Effect from "effect/Effect"

// Run separately when provisioning the database. No account is granted access here.
export const initializePrivileges = Privileges.initialize

export const makePrivileges = <E, R>(
  requireSession: Effect.Effect<{ readonly subjectId: SubjectId }, E, R>,
  isActive: (id: SubjectId) => Effect.Effect<boolean, DirectoryUnavailable>,
  manageOrganizationRoles = false,
) => {
  const administrator = {
    name: "global-admin",
    permissions: [
      Qadi.permission("Global", "users.read"),
      Qadi.permission("Global", "sessions.read"),
      Qadi.permission("Global", "sessions.revoke"),
      Qadi.permission("Global", "sessions.revokeAll"),
      Qadi.permission("Global", "admins.manage"),
      Qadi.permission("Global", "organizations.search"),
      Qadi.permission("Global", "organizations.members.manage"),
      ...(manageOrganizationRoles ? [Qadi.permission("Global", "organizations.roles.manage")] : []),
    ],
  }
  return Privileges.make({
    requireSession,
    isActive,
    // Privileges checks the live assignment and account before invoking this policy.
    check: (id, { scope, action }) =>
      Effect.gen(function* () {
        if (scope._tag !== "Global" || action.includes(":")) return false
        const roles = yield* Qadi.resolveRoleGraph([administrator])
        const subject = Qadi.fromRoles({ id, roles })
        return yield* Qadi.check(Qadi.hasPermission(Qadi.permission("Global", action))).pipe(
          Effect.provide(
            Layer.merge(Qadi.currentSubjectLayer(subject), Qadi.EvaluationServicesNone),
          ),
        )
      }).pipe(Effect.mapError(() => new Authorization.AuthorizationUnavailable())),
  })
}
