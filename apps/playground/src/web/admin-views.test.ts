import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Locator from "effect/ui/testing/Locator"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import type { AdminLocalization } from "./admin.ts"
import { adminEs } from "./admin-es.ts"
import {
  Admin,
  type AdminMutation,
} from "../../../../registry/ui/effect-auth-ui/admin/admin-views.ts"

const user = { subjectId: "a", displayName: "Ada", email: "ada@example.test", status: "Active" }
const session = { sessionId: "hidden-id", issuedAt: 0, expiresAt: 1000, absoluteExpiresAt: 2000 }
const mutation = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["grant", "remove", "revokeAll"]),
    subjectId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("revoke"),
    subjectId: Schema.String,
    sessionId: Schema.String,
  }),
])
const Message = UiSchema.TaggedEnum({
  Query: { value: Schema.String },
  Search: {},
  Select: { id: Schema.String },
  More: {},
  Request: { change: mutation },
  Cancel: {},
  Confirm: {},
})
const host = (localization: AdminLocalization = {}, paged = false) =>
  Html.component({
    name: "AdminHost",
    props: Schema.Struct({}),
    model: Schema.Struct({
      query: Schema.String,
      selected: Schema.Boolean,
      more: Schema.Boolean,
      admin: Schema.Boolean,
      confirm: Schema.UndefinedOr(mutation),
      notice: Schema.String,
    }),
    message: Message,
  }).make({
    init: () => ({
      query: "",
      selected: false,
      more: true,
      admin: false,
      confirm: undefined,
      notice: "",
    }),
    update: ({ model }, message) => {
      switch (message._tag) {
        case "Query":
          return { ...model, query: message.value }
        case "Search":
          return { ...model, notice: "Results: " + model.query }
        case "Select":
          return { ...model, selected: message.id === user.subjectId }
        case "More":
          return { ...model, more: false }
        case "Request":
          return { ...model, confirm: message.change }
        case "Cancel":
          return { ...model, confirm: undefined }
        case "Confirm":
          return {
            ...model,
            admin: model.confirm?.kind === "grant",
            confirm: undefined,
            notice: "Applied: " + model.confirm?.kind,
          }
      }
    },
    view: (h, model) =>
      Admin(h, {
        ...localization,
        controls: {
          input: h.input.attr("data-control", "input"),
          primary: h.button,
          secondary: h.button.attr("data-control", "button"),
        },
        model: {
          ...model,
          ...(paged
            ? {
                paging: {
                  filters: {
                    field: "name" as const,
                    match: "exact" as const,
                    status: "all" as const,
                    sort: "oldest" as const,
                  },
                  dates: true,
                  applied: "",
                  page: 2,
                  total: 26,
                },
              }
            : {}),
          users: paged ? [{ ...user, admin: true, createdAt: 0 }] : [user],
          selected: model.selected ? user : undefined,
          isAdmin: model.admin,
          busy: false,
          additionalFields: [{ label: "Team", value: "Support" }],
          sessions: [session],
          nextCursor: model.more ? "cursor" : undefined,
        },
        actions: {
          query: (value) => Message.Query({ value }),
          search: Message.Search(),
          browse: (_, page) => Message.Query({ value: String(page) }),
          reset: Message.Query({ value: "" }),
          select: (id) => Message.Select({ id }),
          more: Message.More(),
          request: (change: AdminMutation) => Message.Request({ change }),
          cancel: Message.Cancel(),
          confirm: Message.Confirm(),
        },
      }),
  })

it.effect("shows translated paging, grants and creation dates only with projected metadata", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(host({ locale: "en-GB", messages: adminEs }, true), {})
    const users = scene.get(Locator.className("admin-users"))
    const footer = Locator.get(users, Locator.tag("footer"))
    expect(
      Locator.elements(users)
        .filter((node) => node.tag === "ul" || node.tag === "footer")
        .map((node) => node.tag),
    ).toEqual(["ul", "footer"])
    expect(Locator.textOf(footer)).toBe("26–26 de 26AnteriorSiguiente")
    scene
      .expect(Locator.text("26–26 de 26"))
      .toExist()
      .expect(Locator.text("Roles: Administrador"))
      .toExist()
      .expect(Locator.text("Creación: 1 Jan 1970"))
      .toExist()
      .expect(HtmlLocator.role("button", { name: "Siguiente" }))
      .toExist()
      .click(HtmlLocator.role("button", { name: "Anterior" }))
      .expect(HtmlLocator.label("Buscar usuarios"))
      .toHaveValue("1")
  }),
)

const Host = host()
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })

it.effect(
  "overrides individual labels and dynamic copy without changing English or ISO defaults",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        host({ messages: { search: "Find", session: (n) => `Connection ${n}` } }),
        {},
      )
      scene
        .expect(button("Find"))
        .toExist()
        .expect(HtmlLocator.label("Search users"))
        .toExist()
        .click(button(/Ada/))
        .expect(Locator.text("Connection 1"))
        .toExist()
        .click(button("Revoke session"))
        .expect(
          Locator.text("Revoke session issued 1970-01-01T00:00:00.000Z for ada@example.test?"),
        )
        .toExist()
      const english = yield* HtmlScene.make(host(), {})
      english.expect(button("Search")).toExist().expect(button("Find")).toBeAbsent()
    }),
)

it.effect(
  "opts into Spanish independently of the date locale and preserves identities and host data",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(host({ locale: "en-GB", messages: adminEs }), {})
      const issued = new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "long",
        timeZone: "UTC",
      }).format(0)
      scene
        .expect(HtmlLocator.role("form", { name: "Búsqueda de usuarios" }))
        .toExist()
        .expect(HtmlLocator.label("Buscar usuarios"))
        .toExist()
        .click(button(/Ada/))
        .expect(Locator.text("Datos del usuario"))
        .toExist()
        .expect(Locator.text("Support"))
        .toExist()
        .expect(Locator.text("Sesión 1"))
        .toExist()
        .click(button("Revocar sesión"))
        .expect(HtmlLocator.role("group", { name: "Confirmar cambio" }))
        .toExist()
        .expect(Locator.text(`¿Revocar sesión iniciada el ${issued} para ada@example.test?`))
        .toExist()
        .expect(Locator.text("hidden-id"))
        .toBeAbsent()
        .click(button("Cancelar"))
        .click(button("Revocar todas las sesiones"))
        .click(button("Confirmar"))
        .expect(Locator.text("Applied: revokeAll"))
        .toExist()
    }),
)

it.effect("searches, selects a user and pages sessions with host controls", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, {})
    const input = HtmlLocator.label("Search users")
    scene
      .expect(input)
      .toHaveAttribute("data-control", "input")
      .type(input, "Ada")
      .submit(HtmlLocator.role("form", { name: "User search" }))
      .expect(Locator.text("Results: Ada"))
      .toExist()
      .expect(button(/Ada/))
      .toHaveAttribute("data-control", "button")
      .click(button(/Ada/))
      .expect(Locator.text("Team"))
      .toExist()
      .expect(Locator.text("Support"))
      .toExist()
      .expect(Locator.text("hidden-id"))
      .toBeAbsent()
      .expect(Locator.text("cursor"))
      .toBeAbsent()
      .click(button("Load more sessions"))
      .expect(button("Load more sessions"))
      .toBeAbsent()
  }),
)

it.effect("requires confirmation for each session or privilege change and supports cancel", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, {})
    scene.click(button(/Ada/))
    for (const [label, kind] of [
      ["Grant admin", "grant"],
      ["Remove admin", "remove"],
      ["Revoke session", "revoke"],
      ["Revoke all sessions", "revokeAll"],
    ] as const) {
      scene
        .expect(button("Confirm"))
        .toBeAbsent()
        .click(button(label))
        .expect(Locator.text("hidden-id"))
        .toBeAbsent()
        .click(button("Cancel"))
        .expect(button("Confirm"))
        .toBeAbsent()
        .expect(Locator.text("Applied: " + kind))
        .toBeAbsent()
        .click(button(label))
        .click(button("Confirm"))
        .expect(Locator.text("Applied: " + kind))
        .toExist()
    }
  }),
)
