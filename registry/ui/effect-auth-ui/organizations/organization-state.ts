import {
  Inbox,
  Invitations,
  InvitationFilters,
  invitationCopy,
  invitationPageCopy,
} from "./organization-invitation-page.ts"
export { Inbox, Invitation, Invitations } from "./organization-invitation-page.ts"
import { MemberFilters, memberCopy } from "./organization-member-page.ts"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import { Operation, Policy } from "./organization-policy.ts"
import type { VerificationApi } from "./organization-verification.ts"
import type { OrganizationsProps } from "./organizations.ts"

export const english = {
  ...invitationCopy,
  cancelForm: "Cancel",
  matches: "Showing up to 25 matches.",
  created: "Organization created.",
  selected: "Current account updated.",
  saved: "Change saved.",
  policyChanged: "Nothing saved. Roles or their usage changed. Review the refreshed details.",
  deleteBlocked:
    "Role not deleted. Check for changes, member assignments, active invitations or roles that inherit it.",
  savedReload: "Change saved. Reopen management to check access.",
  signIn: "Sign in to continue. Reload if your session has changed.",
  limit: "Check your organization limit or choose another slug.",
  owner: "Keep at least one active owner.",
  invalid: "Check the submitted values and try again.",
  denied: "You do not have permission for this action.",
  failed: "Unable to confirm the current state. Refresh to try again.",
  title: "Organizations",
  ...invitationPageCopy,
  ...memberCopy,
  working: "Working…",
}

type Views = OrganizationsProps<never>
type ManagementViews = NonNullable<Views["management"]>

export interface OrganizationLocalization {
  readonly locale?: string
  readonly messages?: {
    readonly host?: Readonly<Partial<typeof english>>
    readonly organizations?: Views["messages"]
    readonly summary?: Views["summaryMessages"]
    readonly switcher?: NonNullable<Views["switcher"]>["messages"]
    readonly create?: NonNullable<Views["create"]>["messages"]
    readonly search?: NonNullable<Views["search"]>["messages"]
    readonly verification?: NonNullable<Views["verification"]>["messages"]
    readonly inbox?: NonNullable<Views["inbox"]>["messages"]
    readonly members?: NonNullable<ManagementViews["members"]>["messages"]
    readonly roleEditor?: NonNullable<ManagementViews["roleEditor"]>["messages"]
    readonly roles?: NonNullable<ManagementViews["roles"]>["messages"]
    readonly invitations?: NonNullable<ManagementViews["invitations"]>["messages"]
  }
}

export interface OrganizationsOptions extends OrganizationLocalization {
  readonly workspace?: {
    readonly section: NonNullable<Views["section"]>
    readonly key: string
    readonly onReady: (organization: typeof Organization.Type, canEditRoles: boolean) => void
  }
  readonly onManage?: (organization: typeof Organization.Type) => void
  readonly onNotice?: (message: string) => void
  readonly onMemberships?: (memberships: typeof List.Type) => void
  readonly api?: VerificationApi
  readonly globalSearch?: boolean
  readonly roleEditor?: boolean
  readonly introduction?: string
}

export const Organization = Schema.Struct({
  organizationId: Schema.String,
  name: Schema.String,
  slug: Schema.optionalKey(Schema.String),
})
export const Directory = Schema.Struct({ organizations: Schema.Array(Organization) })
export const List = Schema.Struct({ ...Directory.fields, current: Schema.NullOr(Organization) })
export const Roles = Schema.Array(Schema.String)
const Member = Schema.Struct({
  subjectId: Schema.String,
  isOwner: Schema.Boolean,
  roles: Roles,
  name: Schema.optionalKey(Schema.String),
  email: Schema.optionalKey(Schema.String),
  avatar: Schema.optionalKey(Schema.String),
})
export const Members = Schema.Struct({ members: Schema.Array(Member) })
const Management = Schema.Struct({
  target: Organization,
  history: Schema.optionalKey(Schema.Boolean),
  ...Invitations.fields,
  email: Schema.String,
  selectedRoles: Roles,
  policy: Schema.optionalKey(Policy),
  ...Members.fields,
  availableRoles: Roles,
})
const Change = Schema.Struct({
  subjectId: Schema.String,
  kind: Schema.Literals(["grantOwner", "revokeOwner", "remove"]),
})
const State = Schema.Struct({
  memberFilters: Schema.optionalKey(MemberFilters),
  invitationFilters: Schema.optionalKey(InvitationFilters),
  slugEdited: Schema.optionalKey(Schema.Boolean),
  ...List.fields,
  inbox: Schema.optionalKey(Inbox),
  email: Schema.String,
  awaitingCode: Schema.Boolean,
  name: Schema.String,
  slug: Schema.String,
  query: Schema.String,
  results: Schema.optionalKey(Schema.Array(Organization)),
  management: Schema.optionalKey(Management),
  notice: Schema.String,
})
export const empty: typeof State.Type = {
  organizations: [],
  email: "",
  awaitingCode: false,
  current: null,
  name: "",
  slug: "",
  query: "",
  notice: "",
}
export type { OrganizationFilterProps } from "./organization-member-page.ts"

export const Model = Schema.Struct({
  openFilter: Schema.optionalKey(Schema.String),
  data: State,
  expanded: Schema.optionalKey(Schema.Boolean),
  busy: Schema.Boolean,
  confirm: Schema.optionalKey(Change),
  editor: Schema.optionalKey(Schema.Struct({ member: Member, selected: Roles })),
})
export const Action = Schema.Union([
  Schema.Literals([
    "list",
    "create",
    "search",
    "request",
    "complete",
    "cancel",
    "refresh",
    "invite",
  ]),
  Schema.Struct({ accept: Schema.String }),
  Schema.Struct({ reject: Schema.String }),
  Schema.Struct({ resend: Schema.String }),
  Schema.Struct({ revoke: Schema.String }),
  Schema.Struct({ select: Schema.NullOr(Schema.String) }),
  Schema.Struct({ manage: Organization }),
  Schema.Struct({ policy: Schema.Union([Operation, Schema.Literal("confirm")]) }),
  Change,
  Schema.Struct({ subjectId: Schema.String, roles: Roles }),
])
export const Message = UiSchema.TaggedEnum({
  Field: { key: Schema.Literals(["name", "slug", "query"]), value: Schema.String },
  InvitationView: { filters: InvitationFilters },
  MemberView: { filters: MemberFilters },
  FilterOpen: { id: Schema.String, open: Schema.Boolean },
  Filter: {
    list: Schema.Literals(["memberFilters", "invitationFilters"]),
    key: Schema.Literals(["search", "role", "sort"]),
    value: Schema.String,
  },
  ToggleForm: {},
  Run: { action: Action },
  Request: { change: Change },
  Edit: { subjectId: Schema.String },
  Toggle: { role: Schema.String, checked: Schema.Boolean },
  InviteEmail: { value: Schema.String },
  InviteRole: { role: Schema.String, checked: Schema.Boolean },
  SelectRole: { id: Schema.UndefinedOr(Schema.String) },
  RoleId: { value: Schema.String },
  RoleToggle: {
    field: Schema.Literals(["actions", "inherits"]),
    id: Schema.String,
    checked: Schema.Boolean,
  },
  CancelReview: {},
  Save: {},
  Confirm: {},
  Cancel: {},
  Done: { data: State },
})
export class Load extends Command.Service<Load>()("@effect-auth-ui/organizations/Load", {
  args: { data: State, action: Action },
  success: Message,
}) {}
