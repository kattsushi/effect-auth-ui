import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Component from "effect/ui/Component"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import * as Html from "effect/ui/html/Html"
import * as HtmlCommand from "effect/ui/html/HtmlCommand"
import { organizationFilter } from "./organization-filter.ts"
import { organizationButtons } from "./organization-buttons.ts"
import { organizationInput } from "./organization-input.ts"

const english = {
  title: "Roles and permissions",
  catalog: "Role catalog",
  search: "Search by role ID",
  resource: "Effective resource",
  allResources: "All resources",
  clear: "Clear filters",
  noMatches: "No roles match the filters.",
  empty: "No roles are available.",
  effectiveCount: "Effective permissions",
  previous: "Previous page",
  next: "Next page",
  page: "Page",
  total: "Roles",
  create: "New role",
  back: "Back to roles",
  id: "Role ID",
  preset: "This preset is read-only.",
  duplicate: "This ID is already in use.",
  permissions: "Direct permissions",
  inherits: "Inherit permissions from",
  effective: "Current effective permissions",
  none: "None",
  save: "Review changes",
  remove: "Review deletion",
  saveTitle: (id: string) => `Save changes to ${id}?`,
  deleteTitle: (id: string) => `Delete role ${id}?`,
  members: (count: number) => `Members to update: ${count}`,
  invitations: (count: number) => `Invitations to revoke: ${count}`,
  roles: (ids: string) => `Affected roles: ${ids}`,
  blocked:
    "Remove member assignments, active invitations and inherited references before deleting this role.",
  uses: (members: number, invitations: number) =>
    `Assigned members: ${members}. Active invitations: ${invitations}.`,
  confirmSave: "Confirm save",
  confirmDelete: "Confirm deletion",
  cancel: "Cancel",
}
export type RoleEditorMessages = Readonly<Omit<typeof english, "back"> & { back?: string }>
export interface RoleDefinition {
  readonly id: string
  readonly actions: ReadonlyArray<string>
  readonly inherits: ReadonlyArray<string>
}
type Operation = "save" | "delete"

/** Mount only for authorized role editors. Select copies the definition into draft
 * (undefined starts a blank role). Preview the draft or selected deletion ID
 * against catalog.revision; retain the returned impact for that exact request.
 * Cancel clears review. Confirm sends the request with impact.confirmation.
 * Discard stale reviews when the draft, scope or catalog changes. */
export interface OrganizationRoleEditorProps<Msg> {
  readonly messages?: Partial<RoleEditorMessages> | undefined
  readonly model: {
    readonly busy: boolean
    readonly catalog: {
      readonly actions: ReadonlyArray<string>
      readonly roles: ReadonlyArray<
        RoleDefinition & {
          readonly editable: boolean
          readonly effective: ReadonlyArray<string>
        }
      >
      readonly revision: string
    }
    readonly selectedId: string | undefined
    readonly draft: RoleDefinition
    readonly review?:
      | {
          readonly kind: Operation
          readonly impact: {
            readonly members: number
            readonly invitations: number
            readonly roles: ReadonlyArray<string>
            readonly confirmation: string
          }
        }
      | undefined
  }
  readonly actions: {
    readonly select: (id: string | undefined) => Msg
    readonly id: (value: string) => Msg
    readonly toggle: (field: "actions" | "inherits", id: string, checked: boolean) => Msg
    readonly preview: (kind: Operation) => Msg
    readonly cancel: Msg
    readonly confirm: Msg
  }
}

const Browse = UiSchema.TaggedEnum({
  Search: { value: Schema.String },
  Resource: { value: Schema.String },
  Page: { page: Schema.Int },
  Clear: {},
  OpenFilter: { open: Schema.Boolean },
  Select: { id: Schema.UndefinedOr(Schema.String) },
  Back: {},
  Refreshed: {},
})
const Events = UiSchema.TaggedEnum({ Select: { id: Schema.UndefinedOr(Schema.String) } })
const initial = { query: "", resource: "", page: 0, open: false, detail: false, origin: undefined }
const navigation = Html.ref("role-navigation", "button")
const focusNavigation = HtmlCommand.focus(navigation, () => Component.noop)
const pageSize = 10
const resourceOf = (action: string) => action.split(".")[0] || action

// The catalog owns navigation; the host still owns the draft and live review via the slot.
const RoleBrowser = Html.component({
  name: "OrganizationRoleBrowser",
  slots: ["detail"],
  props: Schema.Struct({
    locked: Schema.Boolean,
    reviewing: Schema.Boolean,
    blank: Schema.Boolean,
    actions: Schema.Array(Schema.String),
    roles: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        actions: Schema.Array(Schema.String),
        effective: Schema.Array(Schema.String),
      }),
    ),
    copy: Schema.Struct({
      title: Schema.String,
      create: Schema.String,
      back: Schema.String,
      catalog: Schema.String,
      search: Schema.String,
      resource: Schema.String,
      allResources: Schema.String,
      clear: Schema.String,
      noMatches: Schema.String,
      empty: Schema.String,
      id: Schema.String,
      permissions: Schema.String,
      effectiveCount: Schema.String,
      previous: Schema.String,
      next: Schema.String,
      page: Schema.String,
      total: Schema.String,
    }),
  }),
  events: Events,
  message: Browse,
  model: Schema.Struct({
    query: Schema.String,
    resource: Schema.String,
    page: Schema.Int,
    open: Schema.Boolean,
    detail: Schema.Boolean,
    origin: Schema.UndefinedOr(Schema.String),
  }),
}).make({
  init: ({ props }) => ({ ...initial, detail: props.reviewing }),
  // Cancel retains the draft. A refresh after a conflict can clear it without changing revision.
  onPropsChange: (props, previous) =>
    previous.reviewing && !props.reviewing && props.blank ? Browse.Refreshed() : undefined,
  update: ($, msg) => {
    if (msg._tag === "Refreshed") return { ...$.model, detail: false }
    if ($.props.locked) return $.model
    switch (msg._tag) {
      case "Search":
        return { ...$.model, query: msg.value, page: 0 }
      case "Resource":
        return { ...$.model, resource: msg.value, page: 0, open: false }
      case "OpenFilter":
        return { ...$.model, open: msg.open }
      case "Page":
        return { ...$.model, page: msg.page }
      case "Clear":
        return initial
      case "Select":
        return $.evolve({ detail: true, origin: msg.id, open: false })
          .emit(Events.Select({ id: msg.id }))
          .run(focusNavigation)
      case "Back":
        return $.evolve({ detail: false })
          .emit(Events.Select({ id: undefined }))
          .run(focusNavigation)
    }
  },
  view: (h, { query, resource, page, open, detail, origin }) => {
    const { locked, actions, roles, copy } = h.props
    const button = (disabled: boolean) =>
      organizationButtons(h, disabled).secondary.attr("type", "button")
    const select = (id?: string) => {
      const trigger =
        id === undefined
          ? organizationButtons(h).primary.attr("type", "button").disabled(locked)
          : button(locked)
      return (origin === id ? trigger.ref(navigation) : trigger)
        .on("click", Browse.Select({ id }))
        .children(id ?? copy.create)
    }
    const heading = h.div
      .class("org-role-heading")
      .children(
        h.h2(copy.title),
        detail
          ? button(locked).ref(navigation).on("click", Browse.Back()).children(copy.back)
          : select(),
      )
    if (detail) return h.section.class("org-roles").children(heading, h.slots.detail)
    const resources = [...new Set(actions.map(resourceOf))]
    const search = query.trim().toLowerCase()
    const matches = roles.filter(
      (role) =>
        role.id.toLowerCase().includes(search) &&
        (!resource || role.effective.some((action) => resourceOf(action) === resource)),
    )
    const noResults = roles.length ? copy.noMatches : copy.empty
    const pages = Math.max(1, Math.ceil(matches.length / pageSize))
    const current = Math.max(0, Math.min(page, pages - 1))
    const start = current * pageSize
    return h.section.class("org-roles").children(
      heading,
      h.div.class("org-filters").children(
        organizationInput(h)
          .attrs({ type: "search", "aria-label": copy.search, placeholder: copy.search })
          .disabled(locked)
          .value(query)
          .on("input", ({ value }) => Browse.Search({ value })),
        organizationFilter(h, {
          id: "role-resource",
          label: copy.resource,
          items: [
            { value: "", label: copy.allResources },
            ...resources.map((value) => ({ value, label: value })),
          ],
          disabled: locked,
          value: resource,
          open: open && !locked,
          setOpen: (open) => Browse.OpenFilter({ open }),
          pick: (value) => Browse.Resource({ value }),
        }),
        button(locked || (!query && !resource))
          .on("click", Browse.Clear())
          .children(copy.clear),
      ),
      h.table
        .class("org-role-table")
        .children(
          h.caption(copy.catalog),
          h.thead(
            h.tr(
              h.th.attr("scope", "col").children(copy.id),
              h.th.attr("scope", "col").children(copy.permissions),
              h.th.attr("scope", "col").children(copy.effectiveCount),
            ),
          ),
          h.tbody(
            ...matches
              .slice(start, start + pageSize)
              .map(({ id, actions, effective }) =>
                h.tr
                  .key(id)
                  .children(
                    h.th.attr("scope", "row").children(select(id)),
                    h.td(`${actions.length}`),
                    h.td(`${effective.length}`),
                  ),
              ),
          ),
        ),
      h.footer.class("org-actions org-paging").children(
        h.span
          .attr("role", "status")
          .children(
            matches.length
              ? `${copy.total}: ${matches.length} · ${copy.page} ${current + 1} / ${pages}`
              : noResults,
          ),
        h.div.class("org-actions org-page-nav").children(
          button(locked || current === 0)
            .on("click", Browse.Page({ page: current - 1 }))
            .children(copy.previous),
          button(locked || current + 1 >= pages)
            .on("click", Browse.Page({ page: current + 1 }))
            .children(copy.next),
        ),
      ),
    )
  },
})

export function OrganizationRoleEditor<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages }: OrganizationRoleEditorProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const { busy, catalog, selectedId, draft, review } = model
  const current = Option.getOrUndefined(
    Array.findFirst(catalog.roles, (role) => role.id === selectedId),
  )
  const creating = selectedId === undefined
  const editable = creating || (current?.editable === true && draft.id === selectedId)
  const duplicate =
    creating && Array.some(catalog.roles, (role) => role.id === String.trim(draft.id))
  const invalid = !String.trim(draft.id) || duplicate
  const locked = busy || review !== undefined
  const choices = (field: "actions" | "inherits", title: string, ids: ReadonlyArray<string>) =>
    h.fieldset.children(
      h.legend(title),
      ids.length === 0 && h.p(copy.none),
      ...Array.map(ids, (id) =>
        h.label.key(id).children(
          h.input
            .attr("type", "checkbox")
            .checked(draft[field].includes(id))
            .disabled(locked || !editable)
            .on("change", ({ checked }) => actions.toggle(field, id, checked)),
          id,
        ),
      ),
    )
  const confirmation = ({ kind, impact }: NonNullable<typeof review>) => {
    const deleting = kind === "delete"
    const { members, invitations, roles } = impact
    const blocked =
      deleting &&
      (members !== 0 || invitations !== 0 || Array.some(roles, (id) => id !== selectedId))
    return h.div.class("org-confirm").children(
      h.div
        .attr("role", "status")
        .children(
          h.h3(deleting ? copy.deleteTitle(draft.id) : copy.saveTitle(draft.id)),
          blocked
            ? h.p(copy.uses(members, invitations))
            : h.div(h.p(copy.members(members)), h.p(copy.invitations(invitations))),
          h.p(copy.roles(Array.join(roles, ", ") || copy.none)),
          blocked && h.p(copy.blocked),
        ),
      h.div.class("org-actions").children(
        secondary
          .attr("type", "button")
          .disabled(busy)
          .on("click", actions.cancel)
          .children(copy.cancel),
        primary
          .attr("type", "button")
          .disabled(busy || invalid || blocked || (deleting && creating) || !impact.confirmation)
          .on("click", actions.confirm)
          .children(deleting ? copy.confirmDelete : copy.confirmSave),
      ),
    )
  }
  const detail = h.div.class("org-role-detail").children(
    h.h3(selectedId ?? copy.create),
    h.label(
      copy.id,
      organizationInput(h)
        .attr("type", "text")
        .value(selectedId ?? draft.id)
        .disabled(locked || !creating)
        .on("input", ({ value }) => actions.id(value)),
    ),
    duplicate && h.p.attr("role", "alert").children(copy.duplicate),
    current && !current.editable && h.p(copy.preset),
    choices("actions", copy.permissions, catalog.actions),
    choices(
      "inherits",
      copy.inherits,
      Array.filter(
        Array.map(catalog.roles, (role) => role.id),
        (id) => id !== selectedId,
      ),
    ),
    current && h.div(h.h3(copy.effective), h.p(Array.join(current.effective, ", ") || copy.none)),
    editable &&
      (review
        ? confirmation(review)
        : h.div.class("org-actions").children(
            primary
              .attr("type", "button")
              .disabled(busy || invalid)
              .on("click", actions.preview("save"))
              .children(copy.save),
            !creating &&
              secondary
                .attr("type", "button")
                .disabled(busy)
                .on("click", actions.preview("delete"))
                .children(copy.remove),
          )),
  )
  return RoleBrowser(h, {
    key: catalog.revision,
    props: {
      locked,
      reviewing: review !== undefined,
      blank: creating && draft.id === "",
      actions: catalog.actions,
      roles: catalog.roles,
      copy,
    },
    slots: { detail: View.toNode<Msg, never>(detail) },
    onEmit: ({ id }) => actions.select(id),
  })
}
