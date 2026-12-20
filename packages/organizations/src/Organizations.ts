import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import type { Config } from "./internal.js"

export const OrganizationId = Schema.NonEmptyString
export type OrganizationId = typeof OrganizationId.Type
export const RoleId = Schema.NonEmptyString.check(
  Schema.isTrimmed(),
  Schema.isMaxLength(100),
  Schema.isPattern(/^(?!owner$)[^:\p{Cc}]+$/iu),
)
export type RoleId = typeof RoleId.Type
export const Roles = Schema.Array(RoleId).check(Schema.isUnique())
export type Roles = typeof Roles.Type

const actions = Schema.Array(
  Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isPattern(/^[^:\p{Cc}]+$/u)),
).check(Schema.isUnique())
export const RoleDefinition = Schema.Struct({ id: RoleId, actions, inherits: Roles })
export type RoleDefinition = typeof RoleDefinition.Type
export const RoleCatalog = Schema.Struct({
  actions,
  roles: Schema.Array(
    Schema.Struct({ ...RoleDefinition.fields, editable: Schema.Boolean, effective: actions }),
  ),
  revision: Schema.NonEmptyString,
})
export type RoleCatalog = typeof RoleCatalog.Type
export const RoleChange = Schema.Union([
  Schema.Struct({ kind: Schema.Literals(["create", "update"]), role: RoleDefinition }),
  Schema.Struct({ kind: Schema.Literal("delete"), id: RoleId }),
])
export type RoleChange = typeof RoleChange.Type
export const RoleImpact = Schema.Struct({
  members: Schema.Int,
  invitations: Schema.Int,
  roles: Roles,
  confirmation: Schema.NonEmptyString,
})
export type RoleImpact = typeof RoleImpact.Type

const Slug = Schema.String.check(
  Schema.isMaxLength(63),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
)
const fields = {
  name: Schema.NonEmptyString.check(Schema.isMaxLength(120)),
  slug: Schema.optionalKey(Slug),
}
export const Organization = Schema.Struct({ organizationId: OrganizationId, ...fields })
export type Organization = typeof Organization.Type
export const MemberIdentity = Schema.Struct({
  name: Schema.optionalKey(Schema.NonEmptyString),
  email: Schema.optionalKey(Schema.NonEmptyString),
  avatar: Schema.optionalKey(Schema.NonEmptyString),
})
export type MemberIdentity = typeof MemberIdentity.Type
export const Membership = Schema.Struct({
  ...MemberIdentity.fields,
  subjectId: SubjectId,
  roles: Roles,
  isOwner: Schema.Boolean,
})
export type Membership = typeof Membership.Type

// Invitation and verified directory addresses must share the same normalized key.
const asciiEmail =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
const Email = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String.check(Schema.isPattern(asciiEmail)).pipe(Schema.brand("effect-auth/Email")),
    {
      decode: SchemaGetter.transform((value: string) => value.trim().toLowerCase()),
      encode: SchemaGetter.transform((value: string) => value),
    },
  ),
)
export const InviteInput = Schema.Struct({ email: Email, roles: Roles })
export type InviteInput = typeof InviteInput.Encoded
export const Invitation = Schema.Struct({
  invitationId: Schema.NonEmptyString,
  organizationId: OrganizationId,
  organizationName: fields.name,
  ...InviteInput.fields,
  expiresAt: Schema.Int,
})
export type Invitation = typeof Invitation.Type

class OrganizationError extends Schema.TaggedError<
  OrganizationError,
  { readonly brand: unique symbol }
>()("OrganizationError", {
  reason: Schema.Literals([
    "InvalidOptions",
    "InvalidInput",
    "Conflict",
    "CreationDisabled",
    "OrganizationLimit",
    "MembershipLimit",
    "InvitationPending",
    "AlreadyMember",
    "SlugTaken",
    "NotFound",
    "LastOwner",
    "InactiveSubject",
    "Unavailable",
  ]),
}) {}

export { OrganizationError as Error }

export type Options = typeof Config.Type
export type CreateInput = Omit<Organization, "organizationId">
