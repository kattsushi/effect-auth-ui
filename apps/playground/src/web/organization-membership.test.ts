import { it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import * as Locator from "effect/ui/testing/Locator"
import { organizationEs } from "./organization-es.ts"
import type { OrganizationLocalization } from "./organization-host.ts"
import {
  OrganizationMembers,
  type MembershipChange,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-members.ts"
import { OrganizationRoles } from "../../../../registry/ui/effect-auth-ui/organizations/organization-roles.ts"

const change = Schema.Struct({
  kind: Schema.Literals(["grantOwner", "revokeOwner", "remove"]),
  subjectId: Schema.String,
})
const Message = UiSchema.TaggedEnum({
  Edit: { id: Schema.String },
  Request: { change },
  Cancel: {},
  Confirm: {},
  Toggle: { role: Schema.String, checked: Schema.Boolean },
  Save: {},
})
const host = (messages: OrganizationLocalization["messages"] = {}) =>
  Html.component({
    name: "MembershipHost",
    props: Schema.Struct({
      owner: Schema.Boolean,
      restricted: Schema.Boolean,
      unavailable: Schema.Boolean,
    }),
    model: Schema.Struct({
      owner: Schema.Boolean,
      restricted: Schema.Boolean,
      unavailable: Schema.Boolean,
      editing: Schema.String,
      selected: Schema.Array(Schema.String),
      confirm: Schema.UndefinedOr(change),
      notice: Schema.String,
    }),
    message: Message,
  }).make({
    init: ({ props }) => ({ ...props, editing: "", selected: [], confirm: undefined, notice: "" }),
    update: ({ model }, msg) => {
      switch (msg._tag) {
        case "Edit":
          return { ...model, editing: msg.id, selected: ["admin"] }
        case "Request":
          return { ...model, confirm: msg.change }
        case "Cancel":
          return { ...model, editing: "", confirm: undefined }
        case "Confirm":
          return {
            ...model,
            notice: `${model.confirm?.kind}: ${model.confirm?.subjectId}`,
            confirm: undefined,
          }
        case "Toggle":
          return {
            ...model,
            selected: msg.checked
              ? [...model.selected, msg.role]
              : model.selected.filter((r) => r !== msg.role),
          }
        case "Save":
          return { ...model, notice: `Saved: ${model.selected.join(", ")}`, editing: "" }
      }
    },
    view: (h, model) => {
      const member = {
        subjectId: "account-42",
        ...(model.owner
          ? { name: "Alex", email: "alex@example.test", avatar: "/avatars/alex" }
          : {}),
        roles: model.unavailable ? ["admin", "legacy"] : ["admin"],
        isOwner: model.owner,
        canChangeOwnership: !model.restricted,
        canRemove: !model.restricted,
      }
      return h.div(
        h.p(model.notice),
        model.editing
          ? OrganizationRoles(h, {
              messages: messages.roles,
              model: {
                busy: false,
                member,
                availableRoles: ["admin", "billing"],
                selectedRoles: model.selected,
              },
              actions: {
                toggle: (role, checked) => Message.Toggle({ role, checked }),
                save: Message.Save(),
                cancel: Message.Cancel(),
              },
            })
          : OrganizationMembers(h, {
              messages: messages.members,
              model: { busy: false, members: [member], confirm: model.confirm },
              actions: {
                editRoles: (id) => Message.Edit({ id }),
                request: (change: MembershipChange) => Message.Request({ change }),
                confirm: Message.Confirm(),
                cancel: Message.Cancel(),
              },
            }),
      )
    },
  })
const Host = host()
const button = (name: string) => HtmlLocator.role("button", { name })
const props = { owner: false, restricted: false, unavailable: false }

it.effect("shows projected identity without changing the action target", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, { ...props, owner: true })
    scene
      .expect(Locator.text("Alex"))
      .toExist()
      .expect(Locator.text("alex@example.test"))
      .toExist()
      .click(button("Remove member"))
      .expect(Locator.text("Remove account-42 from this organization?"))
      .toExist()
  }),
)

it.effect("confirms ownership and removal separately for the identified member", () =>
  Effect.gen(function* () {
    for (const [owner, label, kind] of [
      [false, "Grant ownership", "grantOwner"],
      [true, "Revoke ownership", "revokeOwner"],
      [false, "Remove member", "remove"],
    ] as const) {
      const scene = yield* HtmlScene.make(Host, { ...props, owner })
      scene
        .expect(Locator.text("account-42"))
        .toExist()
        .expect(Locator.text(owner ? "Owner" : "Member"))
        .toExist()
        .expect(Locator.text("admin"))
        .toExist()
        .click(button(label))
        .expect(button("Edit roles"))
        .toBeDisabled()
        .click(button("Cancel"))
        .expect(button("Confirm"))
        .toBeAbsent()
        .click(button(label))
        .expect(Locator.text(`${kind}: account-42`))
        .toBeAbsent()
        .click(button("Confirm"))
        .expect(Locator.text(`${kind}: account-42`))
        .toExist()
    }
  }),
)

it.effect(
  "respects host abilities independently of role names and saves only explicit choices",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Host, { ...props, restricted: true })
      const admin = HtmlLocator.label("admin"),
        billing = HtmlLocator.label("billing")
      scene
        .expect(button("Grant ownership"))
        .toBeDisabled()
        .expect(button("Remove member"))
        .toBeDisabled()
        .click(button("Edit roles"))
        .expect(admin)
        .toBeChecked()
        .click(admin)
        .expect(admin)
        .toBeChecked(false)
        .click(button("Cancel"))
        .click(button("Edit roles"))
        .expect(admin)
        .toBeChecked()
        .click(billing)
        .expect(billing)
        .toBeChecked()
        .click(button("Save roles"))
        .expect(Locator.text("Saved: admin, billing"))
        .toExist()
    }),
)

it.effect("blocks replacing unavailable assignments even when absent from the draft", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, { ...props, unavailable: true })
    scene
      .click(button("Edit roles"))
      .expect(Locator.text("legacy"))
      .toExist()
      .expect(HtmlLocator.label("billing"))
      .toBeDisabled()
      .expect(button("Save roles"))
      .toBeDisabled()
      .click(button("Cancel"))
      .expect(Locator.text("legacy"))
      .toExist()
  }),
)

it.effect("localizes confirmations and role controls without translating identifiers", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host(organizationEs), props)
    scene
      .click(button("Eliminar miembro"))
      .expect(Locator.text("¿Eliminar a account-42 de esta organización?"))
      .toExist()
      .click(button("Cancelar"))
      .click(button("Editar roles"))
      .expect(Locator.text("Roles de account-42"))
      .toExist()
      .expect(HtmlLocator.label("admin"))
      .toBeChecked()
      .expect(button("Guardar roles"))
      .toExist()
  }),
)
