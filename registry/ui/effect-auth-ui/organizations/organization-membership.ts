import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import * as UiSchema from "effect/ui/UiSchema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import {
  browseMembers,
  MemberFilters,
  memberCopy,
  memberDefaults,
} from "./organization-member-page.ts"
import { OrganizationCreate, type OrganizationCreateProps } from "./organization-create.ts"
import { OrganizationMembers, type OrganizationMembersProps } from "./organization-members.ts"
import { OrganizationRoles, type OrganizationRolesProps } from "./organization-roles.ts"
import { organizationLabel, type OrganizationSummaryMessages } from "./organization-summary.ts"
import { OrganizationSwitcher, type OrganizationSwitcherProps } from "./organization-switcher.ts"
import {
  Change,
  List,
  Member,
  Members,
  Organization,
  Roles,
  changeMembership,
  createOrganization,
  listMemberships,
  loadMembership,
  membershipCopy,
  selectOrganization,
  toggleRole,
} from "./organization-membership-client.ts"

export { membershipCopy } from "./organization-membership-client.ts"

const Management = Schema.Struct({ target: Organization, ...Members.fields, availableRoles: Roles })
const State = Schema.Struct({
  ...List.fields,
  memberFilters: Schema.optionalKey(MemberFilters),
  name: Schema.String,
  slug: Schema.String,
  management: Schema.optionalKey(Management),
  notice: Schema.String,
})
const empty: typeof State.Type = {
  organizations: [],
  current: null,
  name: "",
  slug: "",
  notice: "",
}
const Action = Schema.Union([
  Schema.Literals(["list", "create"]),
  Schema.Struct({ select: Schema.NullOr(Schema.String) }),
  Schema.Struct({ manage: Organization }),
  Change,
  Schema.Struct({ subjectId: Schema.String, roles: Roles }),
])

// Children own their commands and drafts. Only the selected scope and refresh
// events cross this boundary; no optional feature schemas are needed here.
export const Scope = Schema.Struct({
  busy: Schema.Boolean,
  target: Schema.optionalKey(Organization),
  availableRoles: Roles,
})
export const Events = UiSchema.TaggedEnum({
  Manage: { target: Organization },
  Refresh: { notice: Schema.String, keepTarget: Schema.Boolean },
  Expired: {},
  Pending: { busy: Schema.Boolean },
})
type Section = Component.Mountable<typeof Scope.Type, typeof Events.Type>

export interface MembershipOptions<Views = unknown, Host = unknown> {
  readonly search?: Section
  readonly invitations?: Section
  readonly roleEditor?: Section
  readonly locale?: string
  readonly introduction?: string
  readonly messages?: Views & {
    readonly host?: Partial<typeof membershipCopy & typeof memberCopy & Host>
    readonly organizations?: { readonly management?: string; readonly hint?: string }
    readonly summary?: OrganizationSummaryMessages
    readonly create?: OrganizationCreateProps<never>["messages"]
    readonly switcher?: OrganizationSwitcherProps<never>["messages"]
    readonly members?: OrganizationMembersProps<never>["messages"]
    readonly roles?: OrganizationRolesProps<never>["messages"]
  }
}

const Model = Schema.Struct({
  data: State,
  openFilter: Schema.optionalKey(Schema.String),
  busy: Schema.Boolean,
  ready: Schema.Boolean,
  pending: Schema.Boolean,
  revision: Schema.Int,
  confirm: Schema.optionalKey(Change),
  editor: Schema.optionalKey(Schema.Struct({ member: Member, selected: Roles })),
})
export const Message = UiSchema.TaggedEnum({
  MemberView: { filters: MemberFilters },
  FilterOpen: { id: Schema.String, open: Schema.Boolean },
  Field: { key: Schema.Literals(["name", "slug"]), value: Schema.String },
  Run: { action: Action },
  Request: { change: Change },
  Edit: { subjectId: Schema.String },
  Toggle: { role: Schema.String, checked: Schema.Boolean },
  Child: { event: Events },
  Save: {},
  Confirm: {},
  Cancel: {},
  Done: { data: State },
})
export class Load extends Command.Service<Load>()("@effect-auth-ui/organizations/Membership", {
  args: { data: State, action: Action, notice: Schema.optionalKey(Schema.String) },
  success: Message,
}) {}

export function membershipRequests({ messages }: MembershipOptions = {}) {
  const copy = { ...membershipCopy, ...messages?.host }
  return Load.toLayer(
    Effect.succeed(({ data, action, notice }) =>
      Effect.gen(function* () {
        if (action === "list")
          return { ...empty, ...(yield* listMemberships), notice: notice ?? "" }
        if (action === "create") {
          yield* createOrganization(data.name, data.slug)
          return { ...empty, ...(yield* listMemberships), notice: copy.created }
        }
        if ("select" in action) {
          yield* selectOrganization(action.select)
          return { ...empty, ...(yield* listMemberships), notice: copy.selected }
        }
        if ("manage" in action)
          return {
            ...data,
            memberFilters:
              data.management?.target.organizationId === action.manage.organizationId
                ? (data.memberFilters ?? memberDefaults)
                : memberDefaults,
            management: yield* loadMembership(action.manage),
            notice: notice ?? "",
          }
        if (!data.management) return data
        const { target } = data.management
        yield* changeMembership(target.organizationId, action)
        const list = yield* listMemberships
        const management = yield* loadMembership(target).pipe(
          Effect.catchIf(
            (error) => error !== 401,
            () => Effect.undefined,
          ),
        )
        return {
          ...empty,
          ...list,
          ...(management ? { management } : {}),
          notice: management ? copy.saved : copy.savedReload,
        }
      }).pipe(
        Effect.map((data) => Message.Done({ data })),
        Effect.catch((error): Effect.Effect<typeof Message.Type> => {
          if (error === 401) return Effect.succeed(Message.Child({ event: Events.Expired() }))
          const conflict = action === "create" ? copy.limit : copy.owner
          if (error === 409 || error === 400)
            return Effect.succeed(
              Message.Done({
                data: {
                  ...data,
                  notice: error === 400 ? copy.invalid : conflict,
                },
              }),
            )
          return Effect.succeed(
            Message.Done({
              data: {
                ...empty,
                organizations: data.organizations,
                current: data.current,
                notice: error === 403 ? copy.denied : copy.failed,
              },
            }),
          )
        }),
      ),
    ),
  )
}

export function createOrganizationMembership({
  messages,
  locale = "en",
  introduction,
  search,
  invitations,
  roleEditor,
}: MembershipOptions = {}) {
  const copy = { ...membershipCopy, ...memberCopy, ...messages?.host }
  const initial = { data: empty, ready: false, pending: false, revision: 0, busy: true }
  return Html.component({
    name: "OrganizationMembership",
    props: Schema.Struct({}),
    model: Model,
    message: Message,
  }).make({
    init: ($) => $.set(initial).run(Load.make({ data: empty, action: "list" })),
    update: ($, msg) => {
      const { busy, data, editor, confirm, revision } = $.model
      if (msg._tag === "Done" && busy)
        return { busy: false, ready: true, pending: false, data: msg.data, revision: revision + 1 }
      if (msg._tag === "Child" && msg.event._tag === "Expired")
        return { ...initial, busy: false, data: { ...empty, notice: copy.signIn } }
      if (busy || !$.model.ready) return $.model
      if (msg._tag === "Child" && msg.event._tag === "Pending")
        return { ...$.model, pending: msg.event.busy }
      if ($.model.pending && !(msg._tag === "Child" && msg.event._tag === "Refresh")) return $.model
      const idle = { data, revision, busy: false, pending: false, ready: true }
      // Unmount the previous children (and their scoped requests) before
      // switching accounts or refreshing management after a mutation.
      const load = (action: typeof Action.Type, notice = "") =>
        $.set({ ...idle, busy: true, ready: false, data: empty }).run(
          Load.make({ data, action, notice }),
        )
      if (msg._tag === "Cancel") return idle
      if (confirm) return msg._tag === "Confirm" ? load(confirm) : $.model
      if (editor) {
        if (msg._tag === "Toggle")
          return {
            ...$.model,
            editor: {
              ...editor,
              selected: toggleRole(editor.selected, msg.role, msg.checked),
            },
          }
        if (msg._tag === "Save")
          return load({ subjectId: editor.member.subjectId, roles: editor.selected })
        return $.model
      }
      switch (msg._tag) {
        case "MemberView":
          return { ...idle, data: { ...data, memberFilters: msg.filters } }
        case "FilterOpen":
          if (!msg.open && $.model.openFilter !== msg.id) return $.model
          return { ...idle, openFilter: msg.open ? msg.id : "" }
        case "Field":
          return { ...idle, data: { ...data, [msg.key]: msg.value } }
        case "Child":
          if (msg.event._tag === "Manage") return load({ manage: msg.event.target })
          if (msg.event._tag === "Refresh")
            return load(
              msg.event.keepTarget && data.management ? { manage: data.management.target } : "list",
              msg.event.notice,
            )
          return $.model
        case "Run":
          return load(msg.action)
        case "Request":
          return { ...$.model, confirm: msg.change }
        case "Edit": {
          const member = data.management?.members.find((row) => row.subjectId === msg.subjectId)
          return member ? { ...$.model, editor: { member, selected: member.roles } } : $.model
        }
        default:
          return $.model
      }
    },
    view: (h, { busy: loading, data, confirm, editor, ready, revision, pending, openFilter }) => {
      const busy = loading || pending
      const { management } = data
      const disabled = !ready || busy || !!confirm || !!editor
      const members =
        management &&
        browseMembers(
          h,
          management,
          data.memberFilters,
          locale,
          copy,
          disabled,
          openFilter,
          (id, open) => Message.FilterOpen({ id, open }),
          (filters) => Message.MemberView({ filters }),
        )
      const run = (action: typeof Action.Type) => Message.Run({ action })
      const child = (section: Section | undefined, key: string) =>
        ready &&
        section &&
        section(h, {
          key: key + revision,
          props: {
            busy: disabled,
            ...(management ? { target: management.target } : {}),
            availableRoles: management?.availableRoles ?? [],
          },
          onEmit: (event) => Message.Child({ event }),
        })
      return h.main
        .class("org-page")
        .attr("lang", locale)
        .children(
          h.h1(copy.title),
          ...(introduction ? [h.p(introduction)] : []),
          h.p.attr("role", "status").children(busy ? copy.working : data.notice),
          h.div.class("org-layout").children(
            OrganizationSwitcher(h, {
              messages: messages?.switcher,
              summaryMessages: messages?.summary,
              model: {
                busy: disabled,
                memberships: data.organizations,
                activeOrganizationId: data.current?.organizationId,
              },
              actions: {
                select: (id) => run({ select: id ?? null }),
                manage: (id) => {
                  const target = data.organizations.find((org) => org.organizationId === id)
                  return run(target ? { manage: target } : "list")
                },
              },
            }),
            OrganizationCreate(h, {
              messages: messages?.create,
              model: { busy: disabled, name: data.name, slug: data.slug },
              actions: {
                name: (value) => Message.Field({ key: "name", value }),
                slug: (value) => Message.Field({ key: "slug", value }),
                create: run("create"),
              },
            }),
            child(search, "directory"),
            child(invitations, "inbox"),
            management &&
              members &&
              h.section
                .class("org-management")
                .attr(
                  "aria-label",
                  messages?.organizations?.management ?? "Organization management",
                )
                .children(
                  h.h2(organizationLabel(management.target, messages?.summary)),
                  h.p(
                    messages?.organizations?.hint ??
                      "Managing members does not switch your current account.",
                  ),
                  OrganizationMembers(h, {
                    toolbar: members.toolbar,
                    footer: members.footer,
                    messages: members.noMatches
                      ? { ...messages?.members, empty: copy.noMembers }
                      : messages?.members,
                    model: { busy: busy || !!editor, ...members.model, confirm },
                    actions: {
                      editRoles: (subjectId) => Message.Edit({ subjectId }),
                      request: (change) => Message.Request({ change }),
                      confirm: Message.Confirm(),
                      cancel: Message.Cancel(),
                    },
                  }),
                  editor &&
                    OrganizationRoles(h, {
                      messages: messages?.roles,
                      model: {
                        busy,
                        member: editor.member,
                        availableRoles: management.availableRoles,
                        selectedRoles: editor.selected,
                      },
                      actions: {
                        toggle: (role, checked) => Message.Toggle({ role, checked }),
                        save: Message.Save(),
                        cancel: Message.Cancel(),
                      },
                    }),
                  child(roleEditor, "policy"),
                ),
          ),
        )
    },
  })
}

export function mountOrganizationMembership(options: MembershipOptions = {}) {
  const root = document.getElementById("app")
  if (!root) return
  root.replaceChildren()
  BrowserHost.mount(createOrganizationMembership(options), {}, root).pipe(
    Layer.provide(membershipRequests(options)),
    Layer.launch,
    Effect.runFork,
  )
}
