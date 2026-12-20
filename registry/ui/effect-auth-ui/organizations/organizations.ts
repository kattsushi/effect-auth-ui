import type * as Html from "effect/ui/html/Html"
import { EmailVerification, type EmailVerificationProps } from "./email-verification.ts"
import { OrganizationInbox, type OrganizationInboxProps } from "./organization-inbox.ts"
import {
  OrganizationInvitations,
  type OrganizationInvitationsProps,
} from "./organization-invitations.ts"
import { OrganizationCreate, type OrganizationCreateProps } from "./organization-create.ts"
import { OrganizationSwitcher, type OrganizationSwitcherProps } from "./organization-switcher.ts"
import { OrganizationSearch, type OrganizationSearchProps } from "./organization-search.ts"
import { OrganizationMembers, type OrganizationMembersProps } from "./organization-members.ts"
import {
  OrganizationRoleEditor,
  type OrganizationRoleEditorProps,
} from "./organization-role-editor.ts"
import { OrganizationRoles, type OrganizationRolesProps } from "./organization-roles.ts"
import {
  organizationLabel,
  type OrganizationSummary,
  type OrganizationSummaryMessages,
} from "./organization-summary.ts"

const english = {
  management: "Organization management",
  settings: "Organization settings",
  name: "Name",
  slug: "Slug",
  id: "Organization ID",
  noSlug: "No slug",
  noCatalog: "The role catalog is unavailable.",
  hint: "Managing members does not switch your current account.",
}

export interface OrganizationsProps<Msg> {
  readonly messages?: Readonly<Partial<typeof english>> | undefined
  readonly summaryMessages?: OrganizationSummaryMessages | undefined

  readonly section?: "settings" | "people" | "roles" | undefined
  readonly switcher: OrganizationSwitcherProps<Msg>
  readonly verification?: EmailVerificationProps<Msg> | undefined
  readonly inbox?: OrganizationInboxProps<Msg> | undefined
  readonly create?: OrganizationCreateProps<Msg> | undefined
  readonly search?: OrganizationSearchProps<Msg> | undefined
  readonly management?:
    | {
        readonly target: OrganizationSummary
        readonly members: OrganizationMembersProps<Msg>
        readonly invitations?: OrganizationInvitationsProps<Msg> | undefined
        readonly roleEditor?: OrganizationRoleEditorProps<Msg> | undefined
        readonly roles?: OrganizationRolesProps<Msg> | undefined
      }
    | undefined
}

export function Organizations<Msg>(h: Html.H<Msg>, props: OrganizationsProps<Msg>) {
  const copy = { ...english, ...props.messages }
  const { switcher, verification, inbox, create, search, management } = props
  if (props.section) {
    const layout = h.div.class("org-layout")
    if (!management) return layout.children()
    const { target, members, invitations, roles, roleEditor } = management
    const section = h.section.class("org-management").attr("aria-label", copy.management)
    if (props.section === "settings")
      return layout.children(
        section.children(
          h.h2(copy.settings),
          h.dl(
            h.dt(copy.name),
            h.dd(target.name),
            h.dt(copy.slug),
            h.dd(target.slug ?? props.summaryMessages?.noSlug ?? copy.noSlug),
            h.dt(copy.id),
            h.dd(target.organizationId),
          ),
        ),
      )
    if (props.section === "roles")
      return layout.children(
        section.children(roleEditor ? OrganizationRoleEditor(h, roleEditor) : h.p(copy.noCatalog)),
      )
    return layout.children(
      section.children(
        OrganizationMembers(h, {
          ...members,
          invite: invitations && OrganizationInvitations(h, { ...invitations, part: "invite" }),
        }),
        roles && OrganizationRoles(h, roles),
        invitations && OrganizationInvitations(h, { ...invitations, part: "pending" }),
      ),
    )
  }
  return h.div.class("org-layout").children(
    OrganizationSwitcher(h, switcher),
    verification && EmailVerification(h, verification),
    inbox && OrganizationInbox(h, inbox),
    create && OrganizationCreate(h, create),
    search && OrganizationSearch(h, search),
    management &&
      h.section
        .class("org-management")
        .attr("aria-label", copy.management)
        .children(
          h.h2(organizationLabel(management.target, props.summaryMessages)),
          h.p(copy.hint),
          management.invitations && OrganizationInvitations(h, management.invitations),
          OrganizationMembers(h, management.members),
          management.roles && OrganizationRoles(h, management.roles),
          management.roleEditor && OrganizationRoleEditor(h, management.roleEditor),
        ),
  )
}
