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
import { OrganizationCreate } from "../../../../registry/ui/effect-auth-ui/organizations/organization-create.ts"
import { OrganizationSwitcher } from "../../../../registry/ui/effect-auth-ui/organizations/organization-switcher.ts"
import { OrganizationSearch } from "../../../../registry/ui/effect-auth-ui/organizations/organization-search.ts"

const north = { organizationId: "organization-001", name: "Studio", slug: "north" }
const south = { organizationId: "organization-002", name: "Studio", slug: "south" }
const Message = UiSchema.TaggedEnum({
  Edit: { field: Schema.Literals(["name", "slug", "query"]), value: Schema.String },
  Create: {},
  Search: {},
  Select: { id: Schema.UndefinedOr(Schema.String) },
  Manage: { id: Schema.String },
})
function directory(
  busy = false,
  memberships = [north, south],
  messages: OrganizationLocalization["messages"] = {},
) {
  return Html.component({
    name: "Directory",
    props: Schema.Struct({}),
    message: Message,
    model: Schema.Struct({
      name: Schema.String,
      slug: Schema.String,
      query: Schema.String,
      activeOrganizationId: Schema.UndefinedOr(Schema.String),
      notice: Schema.String,
      searched: Schema.Boolean,
    }),
  }).make({
    init: () => ({
      name: "",
      slug: "",
      query: "",
      activeOrganizationId: undefined,
      notice: "",
      searched: false,
    }),
    update: ({ model }, message) => {
      switch (message._tag) {
        case "Edit":
          return { ...model, [message.field]: message.value }
        case "Create":
          return { ...model, notice: `Created ${model.name} (${model.slug})` }
        case "Select":
          return { ...model, activeOrganizationId: message.id }
        case "Manage":
          return { ...model, notice: `Managing ${message.id}` }
        case "Search":
          return { ...model, searched: true }
      }
    },
    view: (h, model) => {
      const manage = (id: string) => Message.Manage({ id })
      return h.div(
        OrganizationCreate(h, {
          messages: messages.create,
          model: { ...model, busy },
          actions: {
            name: (value) => Message.Edit({ field: "name", value }),
            slug: (value) => Message.Edit({ field: "slug", value }),
            create: Message.Create(),
          },
        }),
        OrganizationSwitcher(h, {
          messages: messages.switcher,
          model: { ...model, busy, memberships },
          actions: { manage, select: (id) => Message.Select({ id }) },
        }),
        OrganizationSearch(h, {
          messages: messages.search,
          model: {
            ...model,
            busy,
            results: model.searched
              ? [south].filter((org) => org.organizationId === model.query)
              : undefined,
          },
          actions: {
            manage,
            query: (value) => Message.Edit({ field: "query", value }),
            search: Message.Search(),
          },
        }),
        h.p(model.notice),
      )
    },
  })
}
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })

it.effect("creates with a name and an optional URL slug", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(directory(), {})
    const form = HtmlLocator.role("form", { name: "Create organization" })
    scene
      .expect(button("Create organization"))
      .toBeDisabled(true)
      .type(HtmlLocator.label("Organization name"), "Studio")
      .submit(form)
      .expect(Locator.text("Created Studio ()"))
      .toExist()
      .type(HtmlLocator.label("URL slug (optional)"), "studio")
      .submit(form)
      .expect(Locator.text("Created Studio (studio)"))
      .toExist()
  }),
)

it.effect("switches by membership ID, manages independently and returns to personal context", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(directory(), {})
    const personal = button("Personal account")
    const target = button(/Select Studio.*north.*organization-001/)
    scene
      .expect(personal)
      .toHaveAttribute("aria-current", "true")
      .click(target)
      .expect(target)
      .toHaveAttribute("aria-current", "true")
      .click(button(/Manage Studio.*south.*organization-002/))
      .expect(Locator.text("Managing organization-002"))
      .toExist()
      .expect(target)
      .toHaveAttribute("aria-current", "true")
      .click(personal)
      .expect(personal)
      .toHaveAttribute("aria-current", "true")
  }),
)

it.effect("offers management but not selection for a search result outside memberships", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(directory(false, []), {})
    const form = HtmlLocator.role("form", { name: "Organization search" })
    scene
      .expect(Locator.text("No organization memberships."))
      .toExist()
      .type(HtmlLocator.label("Search by name or ID"), south.organizationId)
      .submit(form)
      .expect(button(/Select Studio/))
      .toBeAbsent()
      .click(button(/Manage Studio.*south.*organization-002/))
      .expect(Locator.text("Managing organization-002"))
      .toExist()
      .expect(button("Personal account"))
      .toHaveAttribute("aria-current", "true")
      .type(HtmlLocator.label("Search by name or ID"), "missing")
      .submit(form)
      .expect(Locator.text("No matches. Try another name or ID."))
      .toExist()
  }),
)

it.effect("disables directory controls while busy", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(directory(true), {})
    scene
      .expect(HtmlLocator.label("Organization name"))
      .toBeDisabled(true)
      .expect(HtmlLocator.label("Search by name or ID"))
      .toBeDisabled(true)
      .expect(button(/Select Studio.*north/))
      .toBeDisabled(true)
      .expect(button(/Manage Studio.*north/))
      .toBeDisabled(true)
  }),
)

it.effect("localizes directory controls per mount and preserves organization identities", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      directory(false, [north], {
        ...organizationEs,
        create: { ...organizationEs.create, name: "Nombre comercial" },
      }),
      {},
    )
    scene
      .expect(HtmlLocator.label("Nombre comercial"))
      .toExist()
      .expect(button("Crear organización"))
      .toExist()
      .click(button(/Seleccionar Studio.*north.*organization-001/))
      .expect(button(/Administrar Studio.*north.*organization-001/))
      .toExist()
      .expect(HtmlLocator.label("Buscar por nombre o ID"))
      .toExist()
    const other = yield* HtmlScene.make(
      directory(false, [north], { switcher: { select: (label) => "Choose " + label } }),
      {},
    )
    other
      .expect(button(/Choose Studio.*north/))
      .toExist()
      .expect(button("Personal account"))
      .toExist()
  }),
)
