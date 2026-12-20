import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import {
  Events,
  type MembershipOptions,
  Scope,
  membershipCopy,
  mountOrganizationMembership,
} from "./organization-membership.ts"
import { EmailVerification, type EmailVerificationProps } from "./email-verification.ts"
import { OrganizationInbox, type OrganizationInboxProps } from "./organization-inbox.ts"
import {
  OrganizationInvitations,
  type OrganizationInvitationsProps,
} from "./organization-invitations.ts"
import {
  InvitationFilters,
  browseInvitations,
  invitationPageCopy,
} from "./organization-invitation-page.ts"
import { Organization, toggleRole } from "./organization-membership-client.ts"
import {
  makeVerification,
  verificationClient,
  type VerificationApi,
} from "./organization-verification.ts"
import {
  Inbox,
  InvitationDraft,
  VerificationAction,
  accept,
  inbox,
  invitationCopy,
  history,
  reject,
  resend,
  revoke,
  send,
  verify,
} from "./organization-invitation-client.ts"

const Data = Schema.Struct({
  inbox: Schema.optionalKey(Inbox),
  management: Schema.optionalKey(InvitationDraft),
  invitationFilters: Schema.optionalKey(InvitationFilters),
  email: Schema.String,
  awaitingCode: Schema.Boolean,
  notice: Schema.String,
})
const empty = { email: "", awaitingCode: false, notice: "" }
const Action = Schema.Union([
  Schema.Struct({ load: Schema.optionalKey(Organization), kind: Schema.Literal("load") }),
  VerificationAction,
  Schema.Literal("invite"),
  Schema.Struct({ accept: Schema.String }),
  Schema.Struct({ reject: Schema.String }),
  Schema.Struct({ resend: Schema.String }),
  Schema.Struct({ revoke: Schema.String }),
])
export const Message = UiSchema.TaggedEnum({
  FilterOpen: { id: Schema.String, open: Schema.Boolean },
  InvitationView: { filters: InvitationFilters },
  Run: { action: Action },
  Email: { value: Schema.String },
  Toggle: { role: Schema.String, checked: Schema.Boolean },
  Done: { data: Data },
  Joined: {},
  Expired: {},
})
export class Request extends Command.Service<Request>()(
  "@effect-auth-ui/organizations/Invitations",
  {
    args: { data: Data, action: Action },
    success: Message,
  },
) {}

export type OrganizationInvitationsOptions = MembershipOptions<
  {
    readonly verification?: EmailVerificationProps<never>["messages"]
    readonly inbox?: OrganizationInboxProps<never>["messages"]
    readonly invitations?: OrganizationInvitationsProps<never>["messages"]
  },
  typeof invitationCopy & typeof invitationPageCopy
> & { readonly api?: VerificationApi }

export function createOrganizationInvitationsPanel({
  locale = "en",
  messages,
  api,
}: OrganizationInvitationsOptions = {}) {
  const copy = { ...membershipCopy, ...invitationCopy, ...invitationPageCopy, ...messages?.host }
  const requests = Layer.suspend(() => {
    const client = verificationClient(api)
    return Request.toLayer(
      Effect.gen(function* () {
        const verification = yield* makeVerification(client)
        return ({ action, data }) =>
          Effect.gen(function* () {
            const email = yield* verification.session
            const { management } = data
            if (action === "invite")
              return Message.Done({
                data: management ? { ...data, ...(yield* send(management, copy)) } : data,
              })
            if (typeof action === "string")
              return Message.Done({
                data: { ...data, ...(yield* verify(verification, action, email, locale, copy)) },
              })
            if ("reject" in action)
              return Message.Done({
                data: { ...data, ...(yield* reject(data.inbox, action.reject, copy)) },
              })
            if ("resend" in action)
              return Message.Done({
                data: management
                  ? { ...data, ...(yield* resend(management, action.resend, copy)) }
                  : data,
              })
            if ("accept" in action) {
              yield* accept(action.accept)
              return Message.Joined()
            }
            if ("revoke" in action)
              return Message.Done({
                data: management
                  ? { ...data, ...(yield* revoke(management, action.revoke, copy)) }
                  : data,
              })
            const target = action.load
            const received = yield* inbox
            if (!target) return Message.Done({ data: { ...empty, email, inbox: received } })
            const sent = yield* history(target.organizationId)
            return Message.Done({
              data: {
                ...empty,
                email,
                inbox: received,
                management: { target, ...sent, email: "", selectedRoles: [] },
              },
            })
          }).pipe(
            Effect.catch((error): Effect.Effect<typeof Message.Type> => {
              if (error === 401) {
                verification.cancel()
                return Effect.succeed(Message.Expired())
              }
              let notice = copy.failed
              if (error === 409 && action === "invite") notice = copy.existing
              else if (error === 404 || error === 409) notice = copy.unavailable
              else if (error === 403) notice = copy.denied
              else if (error === 400) notice = copy.invalid
              return Effect.succeed(Message.Done({ data: { ...data, notice } }))
            }),
          )
      }),
    ).pipe(Layer.provide(client.layerFetch))
  })

  const Panel = Html.component({
    name: "OrganizationInvitations",
    props: Scope,
    events: Events,
    model: Schema.Struct({
      openFilter: Schema.optionalKey(Schema.String),
      busy: Schema.Boolean,
      loading: Schema.Boolean,
      data: Data,
    }),
    message: Message,
  }).make({
    init: ($) => {
      const target = $.props.target
      return $.set({ busy: true, loading: true, data: empty }).run(
        Request.make({
          data: empty,
          action: { kind: "load", ...(target ? { load: target } : {}) },
        }),
      )
    },
    update: ($, msg) => {
      const { data, busy } = $.model
      if (msg._tag === "Expired")
        return $.set({ data: empty, loading: false, busy: false }).emit(Events.Expired())
      if (msg._tag === "Joined")
        return $.emit(Events.Refresh({ notice: copy.joined, keepTarget: false }))
      if (msg._tag === "Done") {
        const done = { busy: false, loading: false, data: msg.data }
        return $.model.loading ? done : $.set(done).emit(Events.Pending({ busy: false }))
      }
      if (busy || $.props.busy) return $.model
      if (msg._tag === "Run")
        return $.set({ data, busy: true, loading: false })
          .emit(Events.Pending({ busy: true }))
          .run(Request.make({ data, action: msg.action }))
      const { management } = data
      if (!management) return $.model
      if (msg._tag === "FilterOpen") {
        if (!msg.open && $.model.openFilter !== msg.id) return $.model
        return { ...$.model, openFilter: msg.open ? msg.id : "" }
      }
      if (msg._tag === "InvitationView")
        return { ...$.model, openFilter: "", data: { ...data, invitationFilters: msg.filters } }
      const draft =
        msg._tag === "Email"
          ? { email: msg.value }
          : {
              selectedRoles: toggleRole(management.selectedRoles, msg.role, msg.checked),
            }
      return { busy, loading: false, data: { ...data, management: { ...management, ...draft } } }
    },
    view: (h, { busy, data, openFilter }) => {
      const disabled = busy || h.props.busy
      const { management } = data
      const invitations =
        management &&
        browseInvitations(
          h,
          management,
          h.props.availableRoles,
          data.invitationFilters,
          locale,
          copy,
          messages?.invitations,
          disabled,
          openFilter,
          (id, open) => Message.FilterOpen({ id, open }),
          (filters) => Message.InvitationView({ filters }),
        )
      const run = (action: typeof Action.Type) => Message.Run({ action })
      return h.div.attr("lang", locale).children(
        h.p.attr("role", "status").children(busy ? copy.working : data.notice),
        data.inbox &&
          !data.inbox.verified &&
          EmailVerification(h, {
            messages: messages?.verification,
            model: { busy: disabled, email: data.email, awaitingCode: data.awaitingCode },
            actions: { request: run("request"), complete: run("complete"), cancel: run("cancel") },
          }),
        data.inbox &&
          OrganizationInbox(h, {
            messages: messages?.inbox,
            locale,
            model: { busy: disabled, ...data.inbox },
            actions: {
              refresh: run("refresh"),
              reject: (id) => run({ reject: id }),
              accept: (id) => run({ accept: id }),
            },
          }),
        management &&
          invitations &&
          OrganizationInvitations(h, {
            toolbar: invitations.toolbar,
            footer: invitations.footer,
            messages: invitations.messages,
            locale,
            model: {
              busy: disabled,
              ...management,
              historyView: invitations.historyView,
              invitations: invitations.visible,
              availableRoles: h.props.availableRoles,
            },
            actions: {
              email: (value) => Message.Email({ value }),
              toggle: (role, checked) => Message.Toggle({ role, checked }),
              invite: run("invite"),
              ...(management.history ? { resend: (id: string) => run({ resend: id }) } : {}),
              revoke: (id) => run({ revoke: id }),
            },
          }),
      )
    },
  })

  return Component.provide(Panel, requests, {
    local: true,
    onFailure: () => Message.Done({ data: { ...empty, notice: copy.failed } }),
  })
}

export const OrganizationInvitationsPanel = createOrganizationInvitationsPanel()

export function mountOrganizationInvitations(options: OrganizationInvitationsOptions = {}) {
  mountOrganizationMembership({
    ...options,
    invitations: createOrganizationInvitationsPanel(options),
  })
}
