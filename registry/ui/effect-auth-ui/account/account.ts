import * as Schema from "effect/Schema"
import * as Component from "effect/ui/Component"
import * as Html from "effect/ui/html/Html"
import * as HtmlCommand from "effect/ui/html/HtmlCommand"
import { initial, Message, Model, type Page, Request, transition } from "./state.ts"
import type * as Views from "../account-views.ts"
import { SignIn, SignUp, Session } from "../index.ts"

export { type Action, Message, Page, Request } from "./state.ts"

const english = {
  dashboard: "Dashboard",
  login: "Sign in",
  register: "Create account",
  checking: "Checking session…",
  unavailable: "Session unavailable",
  passwordHint: "",
  registering: "Sending registration…",
  signingIn: "Signing in…",
  signingOut: "Signing out…",
  retry: "Check session again",
  footer: "",
}

export interface AccountLocalization {
  readonly locale?: string
  readonly messages?: {
    readonly signIn?: Views.FormProps<unknown>["messages"]
    readonly signUp?: Views.FormProps<unknown>["messages"]
    readonly session?: Views.SessionProps<unknown>["messages"]
    readonly host?: Readonly<Partial<typeof english>> & { readonly startupFailed?: string }
    readonly requests?: {
      readonly uncertain?: string
      readonly logoutFailed?: string
      readonly signedOut?: string
      readonly stillSignedIn?: string
      readonly invalidRegistration?: string
      readonly registered?: string
      readonly passwordRejected?: string
      readonly registrationFailed?: string
      readonly invalidLogin?: string
      readonly verificationRequired?: string
      readonly loginFailed?: string
      readonly loginUnavailable?: string
    }
  }
}

function titleFor(page: Page, pending: boolean, text: typeof english) {
  switch (page.screen) {
    case "dashboard":
      return text.dashboard
    case "login":
      return text.login
    case "register":
      return text.register
    case "unavailable":
      return pending ? page.notice || text.checking : text.unavailable
  }
}

function feedback(page: Page, pending: boolean, text: typeof english) {
  if (!pending) return page.notice || (page.screen === "register" ? text.passwordHint : "")
  if (page.screen === "unavailable") return ""
  return page.screen === "register" ? text.registering : text.signingIn
}

const heading = Html.ref("heading", "h1")
const focus = () => HtmlCommand.focus(heading, () => Component.noop)

const account = Html.component({
  name: "Account",
  props: Schema.Record(Schema.String, Schema.UndefinedOr(Schema.String)),
  model: Model,
  message: Message,
})

export interface AccountOptions extends AccountLocalization {
  readonly minimumPasswordLength?: number
  readonly switchHref?: (screen: "login" | "register") => string | undefined
}

export function createAccount({
  messages = {},
  switchHref,
  minimumPasswordLength,
}: AccountOptions = {}) {
  const text = { ...english, ...messages.host }
  return account.make({
    init: ($) => $.set(initial).run(Request.make({ id: initial.id, action: "restore" })),
    update: ($, message) => {
      const { model, action } = transition($.model, message)
      if (model === $.model) return model
      if (message._tag === "TogglePassword") return model
      if (action === "logout") {
        const page = { ...model.page, notice: text.signingOut }
        return $.set({ ...model, page }).run(Request.make({ id: model.id, action }))
      }
      if (action) return $.set(model).run(Request.make({ id: model.id, action }))
      return $.set(model).run(focus())
    },
    view: (h, { page, pending, passwordVisible }) => {
      const css = h.props
      const title = titleFor(page, pending, text)
      const status = feedback(page, pending, text)
      const controls = () => {
        if (page.screen === "unavailable")
          return pending
            ? null
            : h.form
                .key("unavailable")
                .class(css["form"])
                .attr("method", "post")
                .on("submit", Message.Submit())
                .children(
                  h.button.class(css["primary"]).attr("type", "submit").children(text.retry),
                )
        if (page.screen === "dashboard")
          return Session(h, {
            ...page.claims,
            messages: messages.session ?? {},
            classes: css,
            signOut: Message.Submit(),
          })
        const href = switchHref?.(page.screen === "register" ? "login" : "register")
        const props = {
          ...(minimumPasswordLength !== undefined ? { minimumPasswordLength } : {}),
          ...(href
            ? {
                switchHref: href,
                passwordVisible: !!passwordVisible,
                togglePassword: Message.TogglePassword(),
              }
            : {}),
          messages: (page.screen === "register" ? messages.signUp : messages.signIn) ?? {},
          classes: css,
          pending,
          submit: Message.Submit(),
          switchMode: Message.Switch(),
        }
        return page.screen === "register" ? SignUp(h, props) : SignIn(h, props)
      }
      return h.main.class(css["main"]).children(
        h.section
          .class(css["panel"])
          .attr("aria-labelledby", "title")
          .children(
            h.h1
              .ref(heading)
              .class(css["title"])
              .attrs({
                id: "title",
                tabindex: "-1",
                "aria-describedby": "feedback",
              })
              .children(title),
            h.p
              .class(css["feedback"])
              .attrs({ id: "feedback", role: "status", "aria-atomic": "true" })
              .children(status),
            controls(),
          ),
        text.footer ? h.p.class(css["foot"]).children(text.footer) : null,
      )
    },
  })
}

export const Account = /* @__PURE__ */ createAccount()
