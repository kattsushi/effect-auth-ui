import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"

const english = {
  title: "Your invitations",
  verify: "Verify your email to view and accept invitations.",
  loading: "Loading invitations…",
  empty: "No invitations for your account.",
  hint: "Accepting an invitation keeps your current account active.",
  id: (id: string) => "ID: " + id,
  roles: (names: string) => "Roles: " + names,
  noRoles: "No roles",
  expires: (date: string) => "Expires " + date,
  accept: "Accept invitation",
  reject: "Reject invitation",
  refresh: "Refresh invitations",
}

export interface OrganizationInboxProps<Msg> {
  readonly messages?: Readonly<Partial<typeof english>> | undefined
  readonly locale?: string | undefined

  readonly model: {
    readonly busy: boolean
    readonly verified: boolean
    readonly invitations: ReadonlyArray<{
      readonly invitationId: string
      readonly organizationId: string
      readonly organizationName: string
      readonly roles: ReadonlyArray<string>
      readonly expiresAt: number
    }>
  }
  readonly actions: {
    readonly refresh: Msg
    readonly reject?: (id: string) => Msg
    readonly accept: (id: string) => Msg
  }
}

export function OrganizationInbox<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages, locale = "en" }: OrganizationInboxProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const { busy, verified, invitations } = model
  return h.section
    .class("org-inbox")
    .children(
      h.h2(copy.title),
      !verified && h.p(copy.verify),
      verified &&
        invitations.length === 0 &&
        h.p.attr("role", "status").children(busy ? copy.loading : copy.empty),
      verified &&
        invitations.length > 0 &&
        h.div(
          h.p(copy.hint),
          h.ul
            .class("org-invitation-list")
            .children(
              ...invitations.map(
                ({ invitationId, organizationId, organizationName, roles, expiresAt }) =>
                  h.li
                    .key(invitationId)
                    .children(
                      h.strong(organizationName),
                      h.span(copy.id(organizationId)),
                      h.span(roles.length ? copy.roles(roles.join(", ")) : copy.noRoles),
                      h.span(copy.expires(new Date(expiresAt).toLocaleString(locale))),
                      primary
                        .attr("type", "button")
                        .disabled(busy)
                        .on("click", actions.accept(invitationId))
                        .children(copy.accept),
                      actions.reject &&
                        secondary
                          .attr("type", "button")
                          .disabled(busy)
                          .on("click", actions.reject(invitationId))
                          .children(copy.reject),
                    ),
              ),
            ),
        ),
      verified &&
        secondary
          .attr("type", "button")
          .disabled(busy)
          .on("click", actions.refresh)
          .children(copy.refresh),
    )
}
