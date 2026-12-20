import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Component from "effect/ui/Component"
import * as Html from "effect/ui/html/Html"
import * as HtmlCommand from "effect/ui/html/HtmlCommand"
import { browseMembers, memberDefaults } from "./organization-member-page.ts"
import { organizationModal } from "./organization-dialog.ts"
import { browseInvitations, invitationDefaults } from "./organization-invitation-page.ts"
import { type Policy, selectRole } from "./organization-policy.ts"
import {
  type Action,
  Load,
  Message,
  Model,
  type Organization,
  type OrganizationsOptions,
  empty,
  english,
} from "./organization-state.ts"
import { Organizations } from "./organizations.ts"

const defaults = { search: "", role: "", sort: "" }

function suggestSlug(name: string) {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63)
    .replace(/-$/, "")
}

const trigger = Html.ref("organization-form-trigger", "button")
const firstField = Html.ref("organization-form-field", "input")
const focus = (expanded: boolean) =>
  expanded
    ? HtmlCommand.focus(firstField, () => Component.noop)
    : HtmlCommand.focus(trigger, () => Component.noop)

export function createOrganizationsPanel({
  locale = "en",
  messages,
  globalSearch = false,
  roleEditor = false,
  introduction,
  onManage,
  workspace,
}: OrganizationsOptions = {}) {
  const copy = { ...english, ...messages?.host }
  return Html.component({
    name: "Organizations",
    props: Schema.Struct({}),
    model: Model,
    message: Message,
  }).make({
    init: ($) => $.set({ data: empty, busy: true }).run(Load.make({ data: empty, action: "list" })),
    update: ($, msg) => {
      const { busy, data, editor, confirm, expanded } = $.model
      if (msg._tag === "Done") {
        const changed =
          data.management?.target.organizationId !== msg.data.management?.target.organizationId
        const next = {
          busy: false,
          data: changed
            ? {
                ...msg.data,
                ...(msg.data.memberFilters ? { memberFilters: memberDefaults } : {}),
                ...(msg.data.invitationFilters ? { invitationFilters: invitationDefaults } : {}),
              }
            : msg.data,
        }
        if (!expanded) return next
        // Successful submissions clear the draft. Validation failures retain it.
        const retry = !!(workspace ? msg.data.management?.email : msg.data.name)
        const result = { ...next, expanded: retry }
        return organizationModal ? result : $.set(result).run(focus(retry))
      }
      if (busy) return $.model
      const load = (action: typeof Action.Type) =>
        $.set({
          data,
          busy: true,
          expanded: !!expanded && (action === "create" || action === "invite"),
        }).run(Load.make({ data, action }))
      const management = data.management
      const policy = management?.policy
      if (management && policy && !confirm && !editor) {
        const update = (next: typeof Policy.Type) => ({
          busy: false,
          data: { ...data, notice: "", management: { ...management, policy: next } },
        })
        if (policy.review) {
          if (msg._tag === "CancelReview") {
            const { catalog, selectedId, draft } = policy
            return update({ catalog, selectedId, draft })
          }
          return msg._tag === "Run" &&
            typeof msg.action === "object" &&
            "policy" in msg.action &&
            msg.action.policy === "confirm"
            ? load(msg.action)
            : $.model
        }
        if (msg._tag === "SelectRole") return update(selectRole(policy.catalog, msg.id))
        if (msg._tag === "RoleId" && policy.selectedId === undefined)
          return update({ ...policy, draft: { ...policy.draft, id: msg.value } })
        if (msg._tag === "RoleToggle") {
          const ids = policy.draft[msg.field]
          const values = msg.checked
            ? Array.union(ids, [msg.id])
            : Array.filter(ids, (id) => id !== msg.id)
          return update({ ...policy, draft: { ...policy.draft, [msg.field]: values } })
        }
      }
      if (msg._tag === "Cancel") return { busy: false, data }
      if (confirm) return msg._tag === "Confirm" ? load(confirm) : $.model
      if (editor) {
        if (msg._tag === "Toggle")
          return {
            ...$.model,
            editor: {
              ...editor,
              selected: msg.checked
                ? [...editor.selected, msg.role]
                : editor.selected.filter((role) => role !== msg.role),
            },
          }
        if (msg._tag === "Save")
          return load({ subjectId: editor.member.subjectId, roles: editor.selected })
        return $.model
      }
      switch (msg._tag) {
        case "ToggleForm": {
          let next = data
          if (expanded)
            next = management
              ? { ...data, management: { ...management, email: "", selectedRoles: [] } }
              : { ...data, name: "", slug: "", slugEdited: false }
          const result = { ...$.model, expanded: !expanded, data: { ...next, notice: "" } }
          return organizationModal ? result : $.set(result).run(focus(!expanded))
        }
        case "InvitationView":
          return { ...$.model, openFilter: "", data: { ...data, invitationFilters: msg.filters } }
        case "MemberView":
          return { ...$.model, openFilter: "", data: { ...data, memberFilters: msg.filters } }
        case "FilterOpen":
          if (!msg.open && $.model.openFilter !== msg.id) return $.model
          return { ...$.model, openFilter: msg.open ? msg.id : "" }
        case "Filter": {
          const filters = {
            ...(data[msg.list] ?? defaults),
            [msg.key]: msg.value,
            page: 1,
          }
          return { ...$.model, openFilter: "", data: { ...data, [msg.list]: filters } }
        }
        case "Field": {
          const draft = { ...data, [msg.key]: msg.value }
          if (onManage && msg.key === "name" && !data.slugEdited)
            draft.slug = suggestSlug(msg.value)
          if (onManage && msg.key === "slug") draft.slugEdited = true
          return { ...$.model, data: draft }
        }
        case "InviteEmail":
        case "InviteRole": {
          const management = data.management
          if (!management) return $.model
          const draft =
            msg._tag === "InviteEmail"
              ? { email: msg.value }
              : {
                  selectedRoles: msg.checked
                    ? [...management.selectedRoles, msg.role]
                    : management.selectedRoles.filter((role) => role !== msg.role),
                }
          return { ...$.model, data: { ...data, management: { ...management, ...draft } } }
        }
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
    view: (h, { busy, data, confirm, editor, expanded = false, openFilter }) => {
      const disclosure = {
        expanded,
        trigger,
        firstField,
        cancel: copy.cancelForm,
        notice: busy ? copy.working : data.notice,
        toggle: Message.ToggleForm(),
      }
      const { management, results } = data
      const policy = management?.policy
      const reviewing = !!policy?.review
      const disabled = busy || !!confirm || !!editor || reviewing
      const people = workspace?.section === "people" ? management : undefined
      const members =
        management && (!workspace || people)
          ? browseMembers(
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
          : undefined
      const invitations =
        management && (!workspace || people)
          ? browseInvitations(
              h,
              management,
              management.availableRoles,
              data.invitationFilters,
              locale,
              copy,
              messages?.invitations,
              disabled,
              openFilter,
              (id, open) => Message.FilterOpen({ id, open }),
              (filters) => Message.InvitationView({ filters }),
            )
          : undefined
      const run = (action: typeof Action.Type) => Message.Run({ action })
      const field = (key: "name" | "slug" | "query") => (value: string) =>
        Message.Field({ key, value })
      const manageFrom = (items: ReadonlyArray<typeof Organization.Type>) => (id: string) => {
        const found = items.find((item) => item.organizationId === id)
        return found ? run({ manage: found }) : run("list")
      }
      const cancel = Message.Cancel()
      return h.main.class("org-page").children(
        h.h1(workspace && management ? management.target.name : copy.title),
        ...(!workspace && introduction ? [h.p(introduction)] : []),
        h.p.attr("role", "status").children(busy ? copy.working : data.notice),
        Organizations(h, {
          section: workspace?.section,
          messages: messages?.organizations,
          summaryMessages: messages?.summary,
          verification:
            data.inbox && !data.inbox.verified
              ? {
                  messages: messages?.verification,
                  model: { busy: disabled, email: data.email, awaitingCode: data.awaitingCode },
                  actions: {
                    request: run("request"),
                    complete: run("complete"),
                    cancel: run("cancel"),
                  },
                }
              : undefined,
          inbox: data.inbox && {
            messages: messages?.inbox,
            locale,
            model: { busy: disabled, ...data.inbox },
            actions: {
              refresh: run("refresh"),
              reject: (id: string) => run({ reject: id }),
              accept: (id: string) => run({ accept: id }),
            },
          },
          switcher: {
            compact: !!onManage,
            messages: messages?.switcher,
            summaryMessages: messages?.summary,
            model: {
              busy: disabled,
              memberships: data.organizations,
              activeOrganizationId: data.current?.organizationId,
            },
            actions: {
              select: (id) => run({ select: id ?? null }),
              manage: manageFrom(data.organizations),
            },
          },
          create: {
            disclosure: onManage && !workspace ? disclosure : undefined,
            messages: messages?.create,
            model: { busy: disabled, name: data.name, slug: data.slug },
            actions: { name: field("name"), slug: field("slug"), create: run("create") },
          },
          search: globalSearch
            ? {
                messages: messages?.search,
                summaryMessages: messages?.summary,
                model: { busy: disabled, results, query: data.query },
                actions: {
                  query: field("query"),
                  search: run("search"),
                  manage: manageFrom(results ?? []),
                },
              }
            : undefined,
          management: management && {
            target: management.target,
            invitations: editor
              ? undefined
              : {
                  ...(workspace?.section === "people" ? { disclosure } : {}),
                  toolbar: invitations?.toolbar,
                  footer: invitations?.footer,
                  messages: invitations?.messages ?? messages?.invitations,
                  locale,
                  model: {
                    busy: disabled,
                    email: management.email,
                    availableRoles: management.availableRoles,
                    selectedRoles: management.selectedRoles,
                    historyView: invitations?.historyView ?? false,
                    invitations: invitations?.visible ?? management.invitations,
                  },
                  actions: {
                    email: (value: string) => Message.InviteEmail({ value }),
                    toggle: (role: string, checked: boolean) =>
                      Message.InviteRole({ role, checked }),
                    invite: run("invite"),
                    ...(management.history ? { resend: (id: string) => run({ resend: id }) } : {}),
                    revoke: (id: string) => run({ revoke: id }),
                  },
                },
            members: {
              toolbar: members?.toolbar,
              footer: members?.footer,
              messages: members?.noMatches
                ? { ...messages?.members, empty: copy.noMembers }
                : messages?.members,
              model: {
                busy: busy || !!editor || reviewing,
                ...(members?.model ?? { members: management.members }),
                confirm,
              },
              actions: {
                editRoles: (subjectId) => Message.Edit({ subjectId }),
                request: (change) => Message.Request({ change }),
                confirm: Message.Confirm(),
                cancel,
              },
            },
            roleEditor:
              roleEditor && !editor && policy
                ? {
                    messages: messages?.roleEditor,
                    model: { ...policy, busy: busy || !!confirm },
                    actions: {
                      select: (id) => Message.SelectRole({ id }),
                      id: (value) => Message.RoleId({ value }),
                      toggle: (field, id, checked) => Message.RoleToggle({ field, id, checked }),
                      preview: (kind) => run({ policy: kind }),
                      cancel: Message.CancelReview(),
                      confirm: run({ policy: "confirm" }),
                    },
                  }
                : undefined,
            roles: editor && {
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
                cancel,
              },
            },
          },
        }),
      )
    },
  })
}

export const OrganizationsPanel = createOrganizationsPanel()
