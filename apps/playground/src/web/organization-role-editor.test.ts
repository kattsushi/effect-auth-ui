import { it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlPlay from "effect/ui/html/testing/HtmlPlay"
import * as Locator from "effect/ui/testing/Locator"
import * as TestHost from "effect/ui/testing/TestHost"
import {
  OrganizationRoleEditor,
  type OrganizationRoleEditorProps,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-role-editor.ts"
import { roleEditorEs } from "../../../../registry/ui/effect-auth-ui/organizations/organization-role-editor-es.ts"

const catalog = {
  revision: "v1",
  actions: ["reports.read", "members.invite"],
  roles: [
    {
      id: "reader",
      editable: false,
      actions: ["reports.read"],
      inherits: [],
      effective: ["reports.read"],
    },
    {
      id: "team",
      editable: true,
      actions: ["members.invite"],
      inherits: ["reader"],
      effective: ["members.invite", "reports.read"],
    },
    ...Array.makeBy(9, (index) => ({
      id: `extra-${index}`,
      editable: true,
      actions: [],
      inherits: [],
      effective: [],
    })),
  ],
}
const blank = { id: "", actions: [], inherits: [] }
const kind = Schema.Literals(["save", "delete"])
const Message = UiSchema.TaggedEnum({
  Select: { id: Schema.String },
  Id: { id: Schema.String },
  Toggle: {
    field: Schema.Literals(["actions", "inherits"]),
    id: Schema.String,
    checked: Schema.Boolean,
  },
  Preview: { kind },
  Cancel: {},
  Confirm: {},
})
const host = (
  messages?: OrganizationRoleEditorProps<never>["messages"],
  impact = { members: 2, invitations: 1, roles: ["lead"], confirmation: "opaque" },
  busyOnSelect = false,
  refreshOnConfirm = false,
) =>
  Html.component({
    name: "EditorHost",
    props: Schema.Struct({ busy: Schema.Boolean }),
    message: Message,
    model: Schema.Struct({
      busy: Schema.Boolean,
      selectedId: Schema.UndefinedOr(Schema.String),
      draft: Schema.Struct({
        id: Schema.String,
        actions: Schema.Array(Schema.String),
        inherits: Schema.Array(Schema.String),
      }),
      review: Schema.UndefinedOr(kind),
      notice: Schema.String,
    }),
  }).make({
    init: ({ props }) => ({
      ...props,
      selectedId: undefined,
      draft: blank,
      review: undefined,
      notice: "",
    }),
    update: ({ model }, msg) => {
      const { draft } = model
      switch (msg._tag) {
        case "Select": {
          const role = Option.getOrUndefined(
            Array.findFirst(catalog.roles, (role) => role.id === msg.id),
          )
          return { ...model, busy: busyOnSelect, selectedId: role?.id, draft: role ?? blank }
        }
        case "Id":
          return { ...model, draft: { ...draft, id: msg.id } }
        case "Toggle": {
          const values = draft[msg.field]
          return {
            ...model,
            draft: {
              ...draft,
              [msg.field]: msg.checked
                ? [...values, msg.id]
                : Array.filter(values, (id) => id !== msg.id),
            },
          }
        }
        case "Preview":
          return { ...model, review: msg.kind }
        case "Cancel":
          return { ...model, review: undefined }
        case "Confirm":
          if (refreshOnConfirm)
            return { ...model, selectedId: undefined, draft: blank, review: undefined }
          return {
            ...model,
            review: undefined,
            notice: `${model.review}:${draft.id}:${Array.join(draft.actions, ",")}:${Array.join(draft.inherits, ",")}`,
          }
      }
    },
    view: (h, model) =>
      h.div(
        h.p(model.notice),
        OrganizationRoleEditor(h, {
          messages,
          model: {
            ...model,
            catalog,
            review: model.review ? { kind: model.review, impact } : undefined,
          },
          actions: {
            select: (id) => Message.Select({ id: id ?? "" }),
            id: (id) => Message.Id({ id }),
            toggle: (field, id, checked) => Message.Toggle({ field, id, checked }),
            preview: (kind) => Message.Preview({ kind }),
            cancel: Message.Cancel(),
            confirm: Message.Confirm(),
          },
        }),
      ),
  })
const button = (name: string) => HtmlLocator.role("button", { name })
const label = HtmlLocator.label
const idle = { busy: false }
it.effect("creates a role from catalog choices and preserves IDs with partial copy", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlPlay.make(host({ id: "Identifier" }), idle)
    yield* scene.expect(label("Identifier")).toBeAbsent()
    yield* scene.expect(button("Review changes")).toBeAbsent()
    yield* scene.click(button("New role"))
    yield* scene.expect(button("New role")).toBeAbsent()
    yield* scene.expect(HtmlLocator.role("table")).toBeAbsent()
    yield* scene.expect(button("Review changes")).toBeDisabled()
    yield* scene.type(label("Identifier"), "ops")
    yield* scene.click(label("members.invite"))
    yield* scene.click(label("reader"))
    yield* scene.click(button("Review changes"))
    yield* scene.click(button("Confirm save"))
    yield* scene.expect(Locator.text("save:ops:members.invite:reader")).toExist()
  }).pipe(Effect.provide(TestHost.layer())),
)
it.effect(
  "locks presets, shows current effective permissions and reviews edits before saving",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlPlay.make(host(), idle)
      yield* scene.click(button("reader"))
      yield* scene.expect(label("reports.read")).toBeDisabled()
      yield* scene.expect(button("Review changes")).toBeAbsent()
      yield* scene.expect(button("Review deletion")).toBeAbsent()
      yield* scene.expect(button("team")).toBeAbsent()
      yield* scene.click(button("Back to roles"))
      yield* scene.click(button("team"))
      yield* scene.expect(label("Role ID")).toBeDisabled()
      yield* scene.expect(label("team")).toBeAbsent()
      yield* scene.expect(Locator.text("members.invite, reports.read")).toExist()
      yield* scene.click(label("members.invite"))
      yield* scene.click(button("Review changes"))
      yield* scene.expect(Locator.text("Members to update: 2")).toExist()
      yield* scene.expect(Locator.text("Invitations to revoke: 1")).toExist()
      yield* scene.expect(Locator.text("Affected roles: lead")).toExist()
      yield* scene.expect(label("reader")).toBeDisabled()
      yield* scene.expect(Locator.text("save:team::reader")).toBeAbsent()
      yield* scene.click(button("Cancel"))
      yield* scene.expect(label("members.invite")).toBeChecked(false)
      yield* scene.click(button("Review changes"))
      yield* scene.click(button("Confirm save"))
      yield* scene.expect(Locator.text("save:team::reader")).toExist()
      yield* scene.click(button("Back to roles"))
      yield* scene.click(button("New role"))
      yield* scene.expect(label("reader")).toBeChecked(false)
    }).pipe(Effect.provide(TestHost.layer())),
)
it.effect(
  "returns to the catalog when a review refreshes to a blank policy at the same revision",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlPlay.make(host(undefined, undefined, false, true), idle)
      yield* scene.click(button("New role"))
      yield* scene.type(label("Role ID"), "analyst")
      yield* scene.click(button("Review changes"))
      yield* scene.click(button("Confirm save"))
      yield* scene.expect(button("New role")).toExist()
      yield* scene.expect(label("Role ID")).toBeAbsent()
    }).pipe(Effect.provide(TestHost.layer())),
)
it.effect("blocks deletion for each dependency independently", () =>
  Effect.gen(function* () {
    const empty = { members: 0, invitations: 0, roles: [], confirmation: "token" }
    for (const dependency of [{ members: 1 }, { invitations: 1 }, { roles: ["lead"] }]) {
      const scene = yield* HtmlPlay.make(host(undefined, { ...empty, ...dependency }), idle)
      yield* scene.click(button("team"))
      yield* scene.click(button("Review deletion"))
      yield* scene.expect(button("Confirm deletion")).toBeDisabled()
      yield* scene.click(button("Cancel"))
      yield* scene.expect(button("Confirm deletion")).toBeAbsent()
    }
  }).pipe(Effect.provide(TestHost.layer())),
)
it.effect("confirms an unused role deletion in Spanish", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlPlay.make(
      host(roleEditorEs, { members: 0, invitations: 0, roles: ["team"], confirmation: "token" }),
      idle,
    )
    yield* scene.click(button("team"))
    yield* scene.expect(label("members.invite")).toBeChecked()
    yield* scene.click(button("Revisar eliminación"))
    yield* scene.expect(Locator.text("¿Eliminar el rol team?")).toExist()
    yield* scene.expect(Locator.text("Invitaciones que se revocarán: 0")).toExist()
    yield* scene.click(button("Confirmar eliminación"))
    yield* scene.expect(Locator.text("delete:team:members.invite:reader")).toExist()
  }).pipe(Effect.provide(TestHost.layer())),
)
it.effect(
  "pages the catalog and restores page and combined effective resource filters after editing",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlPlay.make(host(), idle)
      yield* scene.expect(HtmlLocator.role("table", { name: "Role catalog" })).toExist()
      yield* scene.expect(button("Previous page")).toBeDisabled()
      yield* scene.expect(button("extra-8")).toBeAbsent()
      yield* scene.click(button("Next page"))
      yield* scene.expect(Locator.text("Roles: 11 · Page 2 / 2")).toExist()
      yield* scene.click(button("extra-8"))
      yield* scene.expect(button("Next page")).toBeAbsent()
      yield* scene.click(button("Back to roles"))
      yield* scene.expect(button("extra-8")).toExist()
      yield* scene.expect(button("Next page")).toBeDisabled()
      yield* scene.click(button("Previous page"))
      yield* scene.expect(button("team")).toExist()
      yield* scene.click(button("Next page"))
      yield* scene.change(label("Effective resource"), "reports")
      yield* scene.expect(button("reader")).toExist()
      yield* scene.expect(button("team")).toExist()
      yield* scene.expect(button("extra-0")).toBeAbsent()
      yield* scene.type(label("Search by role ID"), " TEAM ")
      yield* scene.expect(button("reader")).toBeAbsent()
      yield* scene
        .expect(HtmlLocator.role("columnheader", { name: "Direct permissions" }))
        .toExist()
      yield* scene.expect(HtmlLocator.role("cell", { name: "1" })).toExist()
      yield* scene
        .expect(HtmlLocator.role("columnheader", { name: "Effective permissions" }))
        .toExist()
      yield* scene.expect(HtmlLocator.role("cell", { name: "2" })).toExist()
      yield* scene.click(button("team"))
      yield* scene.click(label("members.invite"))
      yield* scene.click(button("Review changes"))
      yield* scene.expect(button("Back to roles")).toBeDisabled()
      yield* scene.expect(label("Search by role ID")).toBeAbsent()
      yield* scene.expect(label("Effective resource")).toBeAbsent()
      yield* scene.expect(button("team")).toBeAbsent()
      yield* scene.click(button("Cancel"))
      yield* scene.expect(label("members.invite")).toBeChecked(false)
      yield* scene.click(button("Review changes"))
      yield* scene.click(button("Confirm save"))
      yield* scene.expect(Locator.text("save:team::reader")).toExist()
      yield* scene.click(button("Back to roles"))
      yield* scene.expect(button("team")).toExist()
      yield* scene.expect(button("reader")).toBeAbsent()
      yield* scene.expect(label("Search by role ID")).toHaveValue(" TEAM ")
      yield* scene.expect(label("Effective resource")).toHaveValue("reports")
    }).pipe(Effect.provide(TestHost.layer())),
)
it.effect("resets the page on search and clears combined filters in Spanish", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlPlay.make(host(roleEditorEs), idle)
    yield* scene.click(button("Página siguiente"))
    yield* scene.type(label("Buscar por ID del rol"), "extra-8")
    yield* scene.expect(button("extra-8")).toExist()
    yield* scene.click(button("Nuevo rol"))
    yield* scene.type(label("ID del rol"), "extra-8")
    yield* scene.expect(button("Revisar cambios")).toBeDisabled()
    yield* scene.click(button("Volver a roles"))
    yield* scene.expect(button("extra-8")).toExist()
    yield* scene.change(label("Recurso efectivo"), "members")
    yield* scene.expect(Locator.text("Ningún rol coincide con los filtros.")).toExist()
    yield* scene.click(button("Limpiar filtros"))
    yield* scene.expect(button("reader")).toExist()
    yield* scene.expect(button("Página anterior")).toBeDisabled()
  }).pipe(Effect.provide(TestHost.layer())),
)
it.effect("disables selection and editing while busy", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlPlay.make(host(), { busy: true })
    yield* scene.expect(button("Next page")).toBeDisabled()
    yield* scene.expect(label("Search by role ID")).toBeDisabled()
    yield* scene.expect(button("team")).toBeDisabled()
    yield* scene.expect(button("New role")).toBeDisabled()
    yield* scene.expect(label("Effective resource")).toBeDisabled()
    const detail = yield* HtmlPlay.make(host(undefined, undefined, true), idle)
    yield* detail.click(button("New role"))
    yield* detail.expect(button("Back to roles")).toBeDisabled()
    yield* detail.expect(label("Role ID")).toBeDisabled()
    yield* detail.expect(label("reader")).toBeDisabled()
    yield* detail.expect(label("reports.read")).toBeDisabled()
  }).pipe(Effect.provide(TestHost.layer())),
)
