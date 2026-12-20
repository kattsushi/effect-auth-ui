import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import { organizationFilter } from "./organization-filter.ts"
import { organizationInput } from "./organization-input.ts"
import type { OrganizationInvitationsProps } from "./organization-invitations.ts"

export const invitationCopy = {
  accepted: "Invitation created. Notification accepted for delivery.",
  rejected: "Invitation created. The email provider rejected the notification.",
  unknown: "Invitation created. Email delivery is uncertain.",
  resent: {
    accepted: "Notification accepted for delivery.",
    rejected: "The email provider rejected the notification.",
    unknown: "Email delivery is uncertain.",
  },
  declined: "Invitation rejected.",
  refreshed: "Invitations refreshed.",
  canceled: "Verification canceled.",
  requested: "Check your email for a verification code.",
  requestFailed: "Code request not confirmed. Check your connection and try again later.",
  verificationFailed: "Verification not confirmed. Check the code or request a new one.",
  verified: "Email verified.",
  verifiedReload: "Email verified. Reload to check invitations.",
  joined: "Invitation accepted. Your current account is unchanged.",
  confirmRevoke: (email: string, name: string) => `Revoke the invitation for ${email} to ${name}?`,
  revoked: "Invitation revoked.",
  existing: "Check for an existing invitation or membership.",
  unavailable: "Invitation unavailable or membership limit reached. Refresh invitations.",
}

export const InvitationStatus = Schema.Literals([
  "pending",
  "expired",
  "revoked",
  "accepted",
  "rejected",
])
export const Invitation = Schema.Struct({
  invitationId: Schema.String,
  organizationId: Schema.String,
  organizationName: Schema.String,
  email: Schema.String,
  roles: Schema.Array(Schema.String),
  expiresAt: Schema.Int,
  status: Schema.optionalKey(InvitationStatus),
})
export type InvitationRow = typeof Invitation.Type
export const Invitations = Schema.Struct({ invitations: Schema.Array(Invitation) })
export const Inbox = Schema.Struct({ ...Invitations.fields, verified: Schema.Boolean })

type InvitationManagement = {
  readonly target: { readonly organizationId: string; readonly name: string }
  readonly history?: boolean
  readonly invitations: ReadonlyArray<InvitationRow>
  readonly email: string
  readonly selectedRoles: ReadonlyArray<string>
}

// Each host supplies its own installed transport.
export function invitationRequests(
  post: <A>(
    name: string,
    body: unknown,
    schema: Schema.Decoder<A>,
  ) => Effect.Effect<A, number | Schema.SchemaError>,
  ok: Schema.Decoder<{ readonly ok: true }>,
) {
  const pending = (organizationId: string) => post("invitations", { organizationId }, Invitations)

  const History = Schema.Struct({
    invitations: Schema.Array(Schema.Struct({ ...Invitation.fields, status: InvitationStatus })),
  })
  const history = (organizationId: string) =>
    post("invitationHistory", { organizationId }, History).pipe(
      Effect.map(({ invitations }) => ({ invitations, history: true })),
      Effect.catchIf(
        (error) => error === 404,
        () =>
          pending(organizationId).pipe(
            Effect.map(({ invitations }) => ({ invitations, history: false })),
          ),
      ),
    )

  const reject = (
    received: typeof Inbox.Type | undefined,
    invitationId: string,
    copy: typeof invitationCopy,
  ) =>
    Effect.gen(function* () {
      if (
        !received?.verified ||
        !received.invitations.some((row) => row.invitationId === invitationId)
      )
        return undefined
      yield* post("rejectInvitation", { invitationId }, ok)
      return {
        inbox: {
          ...received,
          invitations: received.invitations.filter((row) => row.invitationId !== invitationId),
        },
        notice: copy.declined,
      }
    })

  const Notification = Schema.Literals(["accepted", "rejected", "unknown"])
  const pendingRow = (management: InvitationManagement, id: string) =>
    management.invitations.find(
      (row) =>
        row.invitationId === id &&
        row.organizationId === management.target.organizationId &&
        (row.status ?? "pending") === "pending",
    )

  const resend = (
    management: InvitationManagement,
    invitationId: string,
    copy: typeof invitationCopy,
  ) =>
    Effect.gen(function* () {
      if (!management.history || !pendingRow(management, invitationId)) return undefined
      const { notification } = yield* post(
        "resendInvitation",
        { organizationId: management.target.organizationId, invitationId },
        Schema.Struct({ notification: Notification }),
      )
      return { notice: copy.resent[notification] }
    })

  const send = <M extends InvitationManagement>(management: M, copy: typeof invitationCopy) =>
    Effect.gen(function* () {
      const { invitation, notification } = yield* post(
        "invite",
        {
          organizationId: management.target.organizationId,
          email: management.email.trim(),
          roles: management.selectedRoles,
        },
        Schema.Struct({
          invitation: Invitation,
          notification: Notification,
        }),
      )
      return {
        management: {
          ...management,
          email: "",
          selectedRoles: [],
          invitations: [invitation, ...management.invitations],
        },
        notice: copy[notification],
      }
    })

  const revoke = <M extends InvitationManagement>(
    management: M,
    invitationId: string,
    copy: typeof invitationCopy,
  ) =>
    Effect.gen(function* () {
      const { target, invitations } = management
      const invitation = pendingRow(management, invitationId)
      if (!invitation || !window.confirm(copy.confirmRevoke(invitation.email, target.name)))
        return undefined
      yield* post("revokeInvitation", { organizationId: target.organizationId, invitationId }, ok)
      return {
        management: {
          ...management,
          invitations: management.history
            ? invitations.map((row) =>
                row.invitationId === invitationId ? { ...row, status: "revoked" as const } : row,
              )
            : invitations.filter((row) => row.invitationId !== invitationId),
        },
        notice: copy.revoked,
      }
    })

  return { pending, history, reject, resend, send, revoke }
}

export const InvitationFilters = Schema.Struct({
  search: Schema.String,
  role: Schema.String,
  sort: Schema.String,
  status: Schema.optionalKey(Schema.String),
  page: Schema.optionalKey(Schema.Int),
})
export const invitationDefaults: typeof InvitationFilters.Type = {
  search: "",
  role: "",
  sort: "",
  status: "pending",
}
export const invitationPageCopy = {
  searchInvitations: "Search by email",
  noInvitations: "No matching invitations.",
  filterStatus: "Filter by status",
  allStatuses: "All statuses",
  filterRole: "Filter by role",
  allRoles: "All roles",
  sort: "Sort by",
  defaultOrder: "Default order",
  emailAsc: "Email A–Z",
  emailDesc: "Email Z–A",
  roleAsc: "Roles A–Z",
  roleDesc: "Roles Z–A",
  resetInvitations: "Clear filters",
  previous: "Previous",
  next: "Next",
  range: (start: number, end: number, total: number) => `${start}–${end} of ${total}`,
}

export function browseInvitations<Msg>(
  h: Html.H<Msg>,
  management: Pick<InvitationManagement, "history" | "invitations">,
  availableRoles: ReadonlyArray<string>,
  filters: typeof InvitationFilters.Type = invitationDefaults,
  locale: string,
  copy: typeof invitationPageCopy,
  messages: OrganizationInvitationsProps<Msg>["messages"],
  disabled: boolean,
  openFilter: string | undefined,
  setOpen: (id: string, open: boolean) => Msg,
  update: (filters: typeof InvitationFilters.Type) => Msg,
) {
  const { invitations: rows, history } = management
  const { search, role, sort, page = 1 } = filters
  const status = history ? (filters.status ?? "pending") : "pending"
  const query = search.trim().toLowerCase()
  const matches = rows.filter(
    (row) =>
      (!status || (row.status ?? "pending") === status) &&
      (!role || row.roles.includes(role)) &&
      row.email.toLowerCase().includes(query),
  )
  if (sort) {
    const value = (row: (typeof rows)[number]) =>
      sort.startsWith("role") ? row.roles.join(", ") : row.email
    const direction = sort.endsWith("Desc") ? -1 : 1
    matches.sort((a, b) => direction * value(a).localeCompare(value(b), locale))
  }
  const size = 10
  const total = matches.length
  const current = Math.max(1, Math.min(page, Math.ceil(total / size)))
  const start = (current - 1) * size
  const visible = matches.slice(start, start + size)
  const roles = [...new Set([...availableRoles, ...rows.flatMap((row) => row.roles)])]
  if (role && !roles.includes(role)) roles.push(role)
  const option = (value: string, label: string) => ({ value, label })
  const select = (
    key: "role" | "sort" | "status",
    label: string,
    items: ReadonlyArray<ReturnType<typeof option>>,
  ) => {
    const id = `invitationFilters-${key}`
    return organizationFilter(h, {
      id,
      label,
      items,
      disabled,
      value: key === "status" ? status : filters[key],
      open: openFilter === id && !disabled,
      setOpen: (open) => setOpen(id, open),
      pick: (value) => update({ ...filters, [key]: value, page: 1 }),
    })
  }
  const button = (locked: boolean) =>
    organizationButtons(h, locked).secondary.attr("type", "button")
  const active = !!search || !!role || status !== "pending"
  const toolbar =
    rows.length || active
      ? h.div.class("org-filters").children(
          organizationInput(h)
            .attrs({
              type: "search",
              placeholder: copy.searchInvitations,
              "aria-label": copy.searchInvitations,
            })
            .disabled(disabled)
            .value(search)
            .on("input", ({ value }) => update({ ...filters, search: value, page: 1 })),
          history &&
            select("status", copy.filterStatus, [
              option("", copy.allStatuses),
              ...InvitationStatus.literals.map((id) =>
                option(id, messages?.statuses?.[id] ?? id[0]!.toUpperCase() + id.slice(1)),
              ),
            ]),
          roles.length > 0 &&
            select("role", copy.filterRole, [
              option("", copy.allRoles),
              ...roles.map((id) => option(id, id)),
            ]),
          select("sort", copy.sort, [
            option("", copy.defaultOrder),
            option("idAsc", copy.emailAsc),
            option("idDesc", copy.emailDesc),
            option("roleAsc", copy.roleAsc),
            option("roleDesc", copy.roleDesc),
          ]),
          active &&
            button(disabled)
              .on("click", update(invitationDefaults))
              .children(copy.resetInvitations),
        )
      : undefined
  const footer =
    total > 0
      ? h.footer.class("org-actions org-paging").children(
          h.span
            .attr("aria-live", "polite")
            .children(copy.range(start + 1, start + visible.length, total)),
          button(disabled || current === 1)
            .on("click", update({ ...filters, page: current - 1 }))
            .children(copy.previous),
          button(disabled || start + size >= total)
            .on("click", update({ ...filters, page: current + 1 }))
            .children(copy.next),
        )
      : undefined
  return {
    toolbar,
    footer,
    visible,
    historyView: status !== "pending",
    messages: !total && active ? { ...messages, empty: copy.noInvitations } : messages,
  }
}
