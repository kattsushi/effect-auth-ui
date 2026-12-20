import * as Authorization from "@effect-auth-ui/core/Authorization"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import type * as Effect from "effect/Effect"

declare const actor: SubjectId
declare const permission: Authorization.Permission
export const guard: Effect.Effect<
  void,
  Authorization.PermissionDenied | Authorization.AuthorizationUnavailable,
  Authorization.Service
> = Authorization.requirePermission(actor, permission)

// @ts-expect-error a plain string is not a branded subject
void Authorization.requirePermission("actor", permission)
// @ts-expect-error the organization is mandatory
void Authorization.requirePermission(actor, { action: "read", scope: { _tag: "Organization" } })
const mixed = { action: "read", scope: { _tag: "Global", organizationId: "one" } } as const
// @ts-expect-error global scope must not carry an organization
void Authorization.requirePermission(actor, mixed)
