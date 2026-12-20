import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import { fields } from "./profile.ts"

export const Page = Schema.Union([
  Schema.Struct({
    screen: Schema.Literals(["login", "register", "unavailable"]),
    notice: Schema.String,
  }),
  Schema.Struct({
    screen: Schema.Literal("dashboard"),
    notice: Schema.String,
    claims: fields.claims,
  }),
])
export type Page = typeof Page.Type

export const Message = UiSchema.TaggedEnum({
  Switch: {},
  TogglePassword: {},
  Submit: {},
  Settled: { id: Schema.Int, outcome: Page },
})

const Action = Schema.Literals(["restore", "login", "register", "logout"])
export type Action = typeof Action.Type

export class Request extends Command.Service<Request>()("@effect-auth-ui/account/Request", {
  args: { id: Schema.Int, action: Action },
  success: Message,
}) {}

const actions = {
  login: "login",
  register: "register",
  dashboard: "logout",
  unavailable: "restore",
} satisfies Record<Page["screen"], Action>

export const Model = Schema.Struct({
  id: Schema.Int,
  pending: Schema.Boolean,
  page: Page,
  passwordVisible: Schema.optional(Schema.Boolean),
})
export type Model = typeof Model.Type

export const initial: Model = {
  id: 1,
  pending: true,
  page: { screen: "unavailable", notice: "" },
}

// Ignored messages retain model identity so hosts can skip rendering and focus effects.
export function transition(
  model: Model,
  message: typeof Message.Type,
): { readonly model: Model; readonly action?: Action } {
  const { id, pending, page } = model
  if (message._tag === "Settled") {
    if (!pending || message.id !== id) return { model }
    return { model: { id, pending: false, page: message.outcome } }
  }
  if (pending) return { model }
  if (message._tag === "TogglePassword") {
    if (page.screen !== "login" && page.screen !== "register") return { model }
    return { model: { ...model, passwordVisible: !model.passwordVisible } }
  }
  if (message._tag === "Switch") {
    if (page.screen !== "login" && page.screen !== "register") return { model }
    const screen = page.screen === "login" ? "register" : "login"
    return { model: { id, pending, page: { screen, notice: "" } } }
  }
  const action = actions[page.screen]
  return {
    action,
    model: {
      id: id + 1,
      pending: true,
      page: action === "logout" ? { screen: "unavailable", notice: "" } : page,
    },
  }
}
