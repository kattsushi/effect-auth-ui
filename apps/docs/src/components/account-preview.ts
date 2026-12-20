import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import * as Html from "effect/ui/html/Html"
import * as HtmlSubscription from "effect/ui/html/HtmlSubscription"
import * as Case from "effect/ui/testing/Case"
import { Session, SignIn, SignUp, classes } from "./preview-controls.ts"

const Screen = Schema.Literals(["Sign in", "Create account", "Session", "Pending", "Rejected"])
const Message = UiSchema.TaggedEnum({ Show: { screen: Screen } })
const show = (screen: typeof Screen.Type) => Message.Show({ screen })

export const fixtures = {
  login: { props: { initial: "Sign in" } },
  register: { props: { initial: "Create account" } },
  session: { props: { initial: "Session" } },
  pending: { props: { initial: "Pending" } },
  rejected: { props: { initial: "Rejected" } },
} as const

const selectView = HtmlSubscription.onCustomEvent("account:preview", ({ detail }) =>
  Schema.is(Screen)(detail) ? show(detail) : undefined,
)
// The controls are installed unchanged. Only the documentation adds this hint.
const submitHint = Subscription.direct<null, never>("demo-submit-hint", undefined, null, () => {
  const describe = ({ target }: Event) => {
    if (!(target instanceof Element)) return
    const button = target.closest<HTMLButtonElement>('[data-account-view] button[type="submit"]')
    if (button) button.title = "Demo only. Nothing is sent or saved."
  }
  document.addEventListener("pointerover", describe)
  document.addEventListener("focusin", describe)
  return () => {
    document.removeEventListener("pointerover", describe)
    document.removeEventListener("focusin", describe)
  }
})
const signedIn = Subscription.make(
  "demo-sign-in",
  Stream.fromEffect(Effect.as(Effect.sleep(800), show("Session"))),
)
const invalid = Subscription.direct<null, ReturnType<typeof show>>(
  "demo-invalid",
  undefined,
  null,
  (_, controls) => {
    const reject = (event: Event) => {
      const field = event.target
      if (field instanceof Element && field.closest('[data-account-view="Sign in"]')) {
        controls.enter(() => controls.emit(show("Rejected")))
      }
    }
    document.addEventListener("invalid", reject, true)
    return () => document.removeEventListener("invalid", reject, true)
  },
)

export const Preview = Html.component({
  name: "AccountPreview",
  props: Schema.Struct({ initial: Screen }),
  model: Screen,
  message: Message,
}).make({
  init: ({ props }) => props.initial,
  update: (_, message) => message.screen,
  subscriptions: ({ model: screen }) => {
    if (screen === "Pending") return [selectView, submitHint, signedIn]
    if (screen === "Sign in") return [selectView, submitHint, invalid]
    return [selectView, submitHint]
  },
  view: (h, screen) => {
    const register = screen === "Create account"
    const props = {
      classes,
      idPrefix: "example-",
      pending: screen === "Pending",
      switchMode: show(register ? "Sign in" : "Create account"),
      submit: show(register ? "Sign in" : "Pending"),
    }
    const form = register ? SignUp : SignIn
    const view = screen === "Session" || register ? screen : "Sign in"
    const feedback = () => {
      if (screen === "Pending") return "Signing in…"
      if (screen === "Rejected") return "Check your email and password."
      return ""
    }
    return h.div
      .attr("data-account-view", view)
      .class(classes.panel)
      .children(
        h.strong.children(view === "Session" ? "Signed in" : view),
        h.p.class(classes.feedback).attr("role", "status").children(feedback()),
        screen === "Session"
          ? Session(h, {
              classes,
              displayName: "Alex Morgan",
              email: "alex@example.test",
              signOut: show("Sign in"),
            })
          : form(h, props),
      )
  },
})

export const cases = Case.make(Preview, fixtures)
