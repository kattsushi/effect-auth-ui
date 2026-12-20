import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlPlay from "effect/ui/html/testing/HtmlPlay"
import * as TestHost from "effect/ui/testing/TestHost"
import * as Locator from "effect/ui/testing/Locator"
import { organizationEs } from "./organization-es.ts"
import {
  proposal,
  selectRole,
} from "../../../../registry/ui/effect-auth-ui/organizations/organization-policy.ts"
import { Organizations } from "../../../../registry/ui/effect-auth-ui/organizations/organizations.ts"

const catalog = {
  actions: ["reports.read"],
  revision: "r1",
  roles: [
    {
      id: "reader",
      editable: true,
      actions: ["reports.read"],
      inherits: [],
      effective: ["reports.read"],
    },
  ],
}
it("keeps catalog metadata out of proposed changes and protects preset roles", () => {
  const policy = selectRole(catalog, "reader")
  expect(proposal(policy, "save")).toEqual({
    kind: "update",
    role: { id: "reader", actions: ["reports.read"], inherits: [] },
  })
  expect(proposal(policy, "delete")).toEqual({ kind: "delete", id: "reader" })
  const preset = selectRole(
    { ...catalog, roles: Array.map(catalog.roles, (role) => ({ ...role, editable: false })) },
    "reader",
  )
  expect(proposal(preset, "save")).toBeUndefined()
  expect(proposal(preset, "delete")).toBeUndefined()
  const blank = selectRole(catalog)
  expect(proposal(blank, "delete")).toBeUndefined()
  expect(proposal({ ...blank, draft: { ...blank.draft, id: " team " } }, "save")).toEqual({
    kind: "create",
    role: { id: "team", actions: [], inherits: [] },
  })
})

const Message = UiSchema.TaggedEnum({ Ignore: {} })
const ignore = () => Message.Ignore()
const host = Html.component({
  name: "OrganizationPolicyHost",
  props: Schema.Struct({ authorized: Schema.Boolean }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: ({ props }) => props.authorized,
  update: ({ model }) => model,
  view: (h, authorized) =>
    Organizations(h, {
      switcher: {
        model: { busy: false, memberships: [], activeOrganizationId: undefined },
        actions: { select: ignore, manage: ignore },
      },
      management: {
        target: { name: "Example", organizationId: "org" },
        members: {
          model: { busy: false, members: [] },
          actions: { editRoles: ignore, request: ignore, cancel: ignore(), confirm: ignore() },
        },
        roleEditor: authorized
          ? {
              messages: organizationEs.roleEditor,
              model: {
                busy: false,
                catalog,
                selectedId: undefined,
                draft: { id: "", actions: [], inherits: [] },
              },
              actions: {
                select: ignore,
                id: ignore,
                toggle: ignore,
                preview: ignore,
                cancel: ignore(),
                confirm: ignore(),
              },
            }
          : undefined,
      },
    }),
})

it.effect("composes the localized policy editor only with an authorized catalog", () =>
  Effect.gen(function* () {
    const create = HtmlLocator.role("button", { name: "Nuevo rol" })
    const limited = yield* HtmlPlay.make(host, { authorized: false })
    yield* limited.expect(Locator.text("Members")).toExist()
    yield* limited.expect(create).toBeAbsent()
    const owner = yield* HtmlPlay.make(host, { authorized: true })
    yield* owner.expect(Locator.text("Members")).toExist()
    yield* owner.expect(create).toExist()
  }).pipe(Effect.provide(TestHost.layer())),
)
