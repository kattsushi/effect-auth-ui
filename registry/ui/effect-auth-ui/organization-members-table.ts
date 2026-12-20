import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import { organizationTable } from "./organization-table.ts"

export interface OrganizationMember {
  readonly subjectId: string
  readonly name?: string
  readonly email?: string
  readonly avatar?: string
  readonly isOwner: boolean
  readonly roles: ReadonlyArray<string>
  readonly canEditRoles?: boolean
  readonly canChangeOwnership?: boolean
  readonly canRemove?: boolean
}

export interface MembershipChange {
  readonly kind: "grantOwner" | "revokeOwner" | "remove"
  readonly subjectId: string
}

const english = {
  title: "Members",
  loading: "Loading members…",
  empty: "No members found.",
  revokeOwner: "Revoke ownership",
  grantOwner: "Grant ownership",
  confirmRemove: (subjectId: string) => `Remove ${subjectId} from this organization?`,
  confirmOwnership: (ownershipLabel: string, subjectId: string) =>
    `${ownershipLabel} for ${subjectId}?`,
  owner: "Owner",
  member: "Member",
  email: "Email",
  noRoles: "No roles",
  roles: "Roles",
  actions: (subjectId: string) => `Actions for ${subjectId}`,
  edit: "Edit roles",
  remove: "Remove member",
  unavailable: "This change is no longer available.",
  cancel: "Cancel",
  confirm: "Confirm",
}

export interface OrganizationMembersProps<Msg> {
  readonly invite?: View.Content<Msg> | undefined
  readonly toolbar?: View.Content<Msg> | undefined
  readonly footer?: View.Content<Msg> | undefined
  readonly messages?: Readonly<Partial<typeof english>> | undefined

  readonly model: {
    readonly busy: boolean
    readonly members: ReadonlyArray<OrganizationMember>
    readonly showEmail?: boolean
    readonly showRoles?: boolean
    readonly confirm?: MembershipChange | undefined
  }
  readonly actions: {
    readonly editRoles: (subjectId: string) => Msg
    readonly request: (change: MembershipChange) => Msg
    readonly cancel: Msg
    readonly confirm: Msg
  }
}

export function OrganizationMembers<Msg>(
  h: Html.H<Msg>,
  { model, actions, invite, toolbar, footer, messages }: OrganizationMembersProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const button = secondary.attr("type", "button")
  const disabled = model.busy || !!model.confirm
  return h.section.class("org-members").children(
    invite
      ? h.div.class("org-member-heading").children(h.h2(copy.title), invite)
      : h.h2(copy.title),
    toolbar,
    model.members.length === 0
      ? h.p.attr("role", "status").children(model.busy ? copy.loading : copy.empty)
      : organizationTable(h, {
          label: copy.title,
          density: "compact",
          rows: model.members,
          rowKey: ({ subjectId }) => subjectId,
          empty: copy.empty,
          columns: [
            {
              key: "member",
              heading: copy.member,
              rowHeader: true,
              cell: ({ subjectId, isOwner, name, avatar }) =>
                h.div(
                  avatar &&
                    /^(?:\/(?![\/\\])|https:\/\/)[^\s\\]+$/i.test(avatar) &&
                    h.img.attrs({
                      src: avatar,
                      alt: "",
                      width: "32",
                      height: "32",
                      referrerpolicy: "no-referrer",
                    }),
                  h.h3(name || subjectId),
                  name && h.p(subjectId),
                  h.span(isOwner ? copy.owner : copy.member),
                ),
            },
            ...((model.showEmail ?? model.members.some((row) => row.email))
              ? [
                  {
                    key: "email",
                    heading: copy.email,
                    cell: ({ email }: OrganizationMember) => h.p(email ?? "—"),
                  },
                ]
              : []),
            ...(model.showRoles === false
              ? []
              : [
                  {
                    key: "roles",
                    heading: copy.roles,
                    cell: ({ roles }: OrganizationMember) =>
                      roles.length === 0
                        ? h.p(copy.noRoles)
                        : h.ul
                            .attr("aria-label", copy.roles)
                            .children(...roles.map((role) => h.li.key(role).children(role))),
                  },
                ]),
            {
              key: "actions",
              heading: copy.actions(copy.title),
              cell: ({ subjectId, isOwner, canEditRoles, canChangeOwnership, canRemove }) => {
                const pending = model.confirm?.subjectId === subjectId ? model.confirm : undefined
                const ownership = isOwner ? "revokeOwner" : "grantOwner"
                const ownershipLabel = isOwner ? copy.revokeOwner : copy.grantOwner
                const question =
                  pending?.kind === "remove"
                    ? copy.confirmRemove(subjectId)
                    : copy.confirmOwnership(ownershipLabel, subjectId)
                const allowed =
                  pending?.kind === "remove"
                    ? canRemove !== false
                    : pending?.kind === ownership && canChangeOwnership !== false
                return h.div(
                  h.div
                    .class("org-actions")
                    .attrs({ role: "group", "aria-label": copy.actions(subjectId) })
                    .children(
                      button
                        .disabled(disabled || canEditRoles === false)
                        .on("click", actions.editRoles(subjectId))
                        .children(copy.edit),
                      button
                        .disabled(disabled || canChangeOwnership === false)
                        .on("click", actions.request({ kind: ownership, subjectId }))
                        .children(ownershipLabel),
                      button
                        .disabled(disabled || canRemove === false)
                        .on("click", actions.request({ kind: "remove", subjectId }))
                        .children(copy.remove),
                    ),
                  pending &&
                    h.div.class("org-confirm").children(
                      h.p.attr("role", "alert").children(allowed ? question : copy.unavailable),
                      button.disabled(model.busy).on("click", actions.cancel).children(copy.cancel),
                      primary
                        .attr("type", "button")
                        .disabled(model.busy || !allowed)
                        .on("click", actions.confirm)
                        .children(copy.confirm),
                    ),
                )
              },
            },
          ],
        }),
    footer,
  )
}
