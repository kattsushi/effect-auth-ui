import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import {
  browseInvitations,
  invitationDefaults,
  InvitationFilters,
  invitationPageCopy,
  Invitations,
  type InvitationRow,
} from "./ui/auth/organization-invitation-page.ts"
import { OrganizationInvitations } from "./ui/auth/organization-invitations.ts"
import { Roles, toggleRole } from "./ui/auth/organization-membership-client.ts"

const availableRoles = ["editor", "viewer", "reviewer"]
const State = Schema.Struct({
  ...Invitations.fields,
  filters: InvitationFilters,
  open: Schema.String,
  email: Schema.String,
  selectedRoles: Roles,
  notice: Schema.String,
  resends: Schema.Int,
})

function invitation(
  now: number,
  id: number,
  email: string,
  roles: readonly string[],
  status: InvitationRow["status"] = "pending",
): InvitationRow {
  return {
    invitationId: `invite-${id}`,
    organizationId: "studio",
    organizationName: "Studio",
    email,
    roles,
    status,
    expiresAt: now + (status === "pending" ? 7 : -1) * 86400000,
  }
}

export function mount(root: HTMLElement): void {
  const now = Date.now()
  const history = ["accepted", "expired", "revoked", "rejected"] as const
  const invitations = Array.from({ length: 16 + history.length }, (_, index) =>
    invitation(
      now,
      index + 1,
      `guest${index + 1}@example.test`,
      [availableRoles[index % availableRoles.length]!],
      history[index - 16],
    ),
  )
  const Preview = Html.component({
    name: "InvitationsPreview",
    model: State,
    message: Schema.Union([State, Schema.String]),
  }).make({
    init: () => ({
      invitations,
      filters: invitationDefaults,
      open: "",
      email: "",
      selectedRoles: [],
      notice: "",
      resends: 0,
    }),
    update: ($, next) => (typeof next === "string" ? { ...$.model, open: next } : next),
    view: (h, state) => {
      const { invitations, filters, selectedRoles } = state
      const page = browseInvitations(
        h,
        { invitations, history: true },
        availableRoles,
        filters,
        "en",
        invitationPageCopy,
        undefined,
        false,
        state.open,
        (id, open) => (open ? id : ""),
        (filters) => ({ ...state, filters, open: "" }),
      )
      const email = state.email.trim().toLowerCase()
      const duplicate = invitations.some((row) => row.email === email && row.status === "pending")
      const recipient = (id: string) => invitations.find((row) => row.invitationId === id)!.email
      return OrganizationInvitations(h, {
        toolbar: h.div(h.output(state.notice), page.toolbar),
        footer: page.footer,
        messages: page.messages,
        model: {
          busy: false,
          availableRoles,
          email: state.email,
          selectedRoles,
          invitations: page.visible,
          historyView: page.historyView,
        },
        actions: {
          email: (email) => ({ ...state, email, notice: "" }),
          toggle: (role, checked) => ({
            ...state,
            selectedRoles: toggleRole(selectedRoles, role, checked),
          }),
          invite: duplicate
            ? { ...state, notice: `An invitation for ${email} is already pending.` }
            : {
                ...state,
                email: "",
                selectedRoles: [],
                filters: invitationDefaults,
                open: "",
                invitations: [
                  invitation(now, invitations.length + 1, email, selectedRoles),
                  ...invitations,
                ],
                notice: `Invitation created for ${email}. No email was sent.`,
              },
          resend: (id) => ({
            ...state,
            resends: state.resends + 1,
            notice: `Simulated resend #${state.resends + 1} for ${recipient(id)}. No email was sent.`,
          }),
          revoke: (id) => ({
            ...state,
            invitations: invitations.map((row) =>
              row.invitationId === id ? { ...row, status: "revoked" as const } : row,
            ),
            notice: `Invitation revoked for ${recipient(id)}.`,
          }),
        },
      })
    },
  })
  BrowserHost.mount(Preview, {}, root).pipe(Layer.launch, Effect.runFork)
}
