import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import {
  organizationForm,
  organizationModal,
  type OrganizationDisclosure,
} from "./organization-dialog.ts"
import { organizationTable } from "./organization-table.ts"
import { organizationInput } from "./organization-input.ts"

const english = {
  title: "Invitations",
  form: "Invite a member",
  email: "Invite by email",
  optionalRoles: "Roles (optional)",
  unavailable: "A selected role is no longer available. Refresh before inviting.",
  send: "Send invitation",
  pending: "Pending invitations",
  loading: "Loading invitations…",
  empty: "No pending invitations.",
  roles: (names: string) => "Roles: " + names,
  noRoles: "No roles",
  expires: (date: string) => "Expires " + date,
  revoke: "Revoke invitation",
  resend: "Resend invitation",
  history: "Invitation history",
  status: "Status",
  actions: "Actions",
  statuses: {
    pending: "Pending",
    accepted: "Accepted",
    rejected: "Rejected",
    expired: "Expired",
    revoked: "Revoked",
  },
}

export interface OrganizationInvitationsProps<Msg> {
  readonly disclosure?: OrganizationDisclosure<Msg> | undefined
  readonly part?: "invite" | "pending"
  readonly toolbar?: View.Content<Msg> | undefined
  readonly footer?: View.Content<Msg> | undefined
  readonly messages?: Readonly<Partial<typeof english>> | undefined
  readonly locale?: string | undefined

  readonly model: {
    readonly historyView?: boolean
    readonly busy: boolean
    readonly email: string
    readonly availableRoles: ReadonlyArray<string>
    readonly selectedRoles: ReadonlyArray<string>
    readonly invitations: ReadonlyArray<{
      readonly status?: keyof typeof english.statuses
      readonly invitationId: string
      readonly email: string
      readonly roles: ReadonlyArray<string>
      readonly expiresAt: number
    }>
  }
  readonly actions: {
    readonly email: (value: string) => Msg
    readonly toggle: (role: string, checked: boolean) => Msg
    readonly invite: Msg
    readonly resend?: (id: string) => Msg
    readonly revoke: (id: string) => Msg
  }
}

export function OrganizationInvitations<Msg>(
  h: Html.H<Msg>,
  {
    model,
    actions,
    disclosure,
    part,
    toolbar,
    footer,
    messages,
    locale = "en",
  }: OrganizationInvitationsProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const { busy, email, availableRoles, selectedRoles, invitations } = model
  const rowActions = (id: string) =>
    h.div
      .class("org-actions")
      .children(
        actions.resend &&
          secondary
            .attr("type", "button")
            .disabled(busy)
            .on("click", actions.resend(id))
            .children(copy.resend),
        secondary
          .attr("type", "button")
          .disabled(busy)
          .on("click", actions.revoke(id))
          .children(copy.revoke),
      )
  const heading =
    model.historyView || invitations.some((row) => row.status && row.status !== "pending")
      ? copy.history
      : copy.pending
  const unavailable = selectedRoles.some((role) => !availableRoles.includes(role))
  const input = organizationInput(h)
  const form = (cancel?: View.Content<Msg>) =>
    h.form
      .attr("aria-label", copy.form)
      .on("submit", actions.invite)
      .on("keydown", ({ key, composing }) =>
        !organizationModal && key === "Escape" && !composing ? disclosure?.toggle : undefined,
      )
      .children(
        h.label(
          copy.email,
          (disclosure ? input.ref(disclosure.firstField) : input)
            .attrs({ type: "email", required: "", autocomplete: "off" })
            .value(email)
            .disabled(busy)
            .on("input", ({ value }) => actions.email(value)),
        ),
        availableRoles.length > 0 &&
          h.fieldset.class("org-roles").children(
            h.legend(copy.optionalRoles),
            ...availableRoles.map((role) =>
              h.label.key(role).children(
                h.input
                  .attr("type", "checkbox")
                  .checked(selectedRoles.includes(role))
                  .disabled(busy)
                  .on("change", ({ checked }) => actions.toggle(role, checked)),
                role,
              ),
            ),
          ),
        unavailable && h.p.attr("role", "alert").children(copy.unavailable),
        h.footer.class("org-invite-actions").children(
          cancel,
          primary
            .attr("type", "submit")
            .disabled(busy || !email.trim() || unavailable)
            .children(copy.send),
        ),
      )
  const invite = () =>
    disclosure ? organizationForm(h, disclosure, copy.form, busy, { withCancel: form }) : form()
  if (part === "invite") return invite()
  return h.section.class("org-invitations").children(
    part === "pending" ? h.h2(heading) : h.h2(copy.title),
    part !== "pending" && invite(),
    part !== "pending" && h.h3(heading),
    toolbar,
    invitations.length === 0
      ? h.p.attr("role", "status").children(busy ? copy.loading : copy.empty)
      : organizationTable(h, {
          label: heading,
          density: "compact",
          rows: invitations,
          rowKey: ({ invitationId }) => invitationId,
          empty: copy.empty,
          columns: [
            {
              key: "email",
              heading: copy.email,
              rowHeader: true,
              cell: ({ email }) => email,
            },
            {
              key: "pending",
              heading: heading,
              cell: ({ roles, expiresAt }) =>
                h.div(
                  h.p(roles.length ? copy.roles(roles.join(", ")) : copy.noRoles),
                  h.p(copy.expires(new Date(expiresAt).toLocaleString(locale))),
                ),
            },
            {
              key: "revoke",
              heading: copy.actions,
              cell: ({ invitationId, status }) =>
                !status || status === "pending"
                  ? rowActions(invitationId)
                  : h.span(copy.statuses[status]),
            },
          ],
        }),
    footer,
  )
}
