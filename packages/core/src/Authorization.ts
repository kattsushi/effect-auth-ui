import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { SubjectId } from "./Identity.js"

export const Permission = Schema.Struct({
  action: Schema.NonEmptyString,
  scope: Schema.Union([
    Schema.TaggedStruct("Global", { organizationId: Schema.optionalKey(Schema.Never) }),
    Schema.TaggedStruct("Organization", { organizationId: Schema.NonEmptyString }),
  ]),
})
export type Permission = typeof Permission.Type

export class PermissionDenied extends Schema.TaggedError<
  PermissionDenied,
  { readonly brand: unique symbol }
>()("PermissionDenied", {
  subjectId: SubjectId,
  permission: Permission,
}) {}

export class AuthorizationUnavailable extends Schema.TaggedError<
  AuthorizationUnavailable,
  { readonly brand: unique symbol }
>()("AuthorizationUnavailable", {}) {}

export class Service extends Context.Service<
  Service,
  {
    readonly check: (
      subjectId: SubjectId,
      permission: Permission,
    ) => Effect.Effect<boolean, AuthorizationUnavailable>
  }
>()("@effect-auth-ui/core/Authorization/Service") {}

export const requirePermission: (
  subjectId: SubjectId,
  permission: Permission,
) => Effect.Effect<void, PermissionDenied | AuthorizationUnavailable, Service> = Effect.fn(
  "Authorization.requirePermission",
)(function* (subjectId: SubjectId, permission: Permission) {
  const policy = yield* Service
  const requested = yield* Schema.decodeEffect(Permission)(permission).pipe(Effect.orDie)
  const allowed = yield* policy.check(subjectId, requested)
  if (allowed !== true) {
    return yield* new PermissionDenied({ subjectId, permission: requested })
  }
})
