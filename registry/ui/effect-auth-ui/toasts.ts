import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Subscription from "effect/ui/Subscription"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as Toast from "effect/ui/kit/Toast"
import { toastHost, toastRequest } from "./toast-host.ts"

const Notice = Schema.Struct({
  message: Schema.String,
  variant: Schema.Literals(["success", "danger", "neutral"]),
})
const isNotice = Schema.is(Notice)
const eventName = "effect-auth-ui:toast"
export function notify(message: string, variant: typeof Notice.Type.variant = "neutral") {
  window.dispatchEvent(new CustomEvent(eventName, { detail: { message, variant } }))
}

const notices = Subscription.direct<null, typeof Notice.Type>(
  eventName,
  undefined,
  null,
  (_, { emit }) => {
    const receive = (event: Event) => {
      if (event instanceof CustomEvent && isNotice(event.detail)) emit(event.detail)
    }
    window.addEventListener(eventName, receive)
    return () => window.removeEventListener(eventName, receive)
  },
)

// Only a descendant can send to the nearest ToastProvider.
const Listener = Html.component({
  name: "AuthToastListener",
  model: Schema.Null,
  message: Notice,
}).make({
  init: () => null,
  subscriptions: () => [notices],
  update: ($, { message, variant }) => {
    // An action replaces the previous result, including a resend after an invite.
    return $.send(Toast.ToastProvider, toastRequest("auth-result", message, variant))
  },
  view: (h) => h.span.attr("hidden", ""),
})

let instance = 0

export function mountToasts(root: HTMLElement, locale: "en" | "es"): () => void {
  const label = locale === "es" ? "Notificaciones" : "Notifications"
  const Host = Html.component({
    name: "AuthToasts",
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => toastHost(h, label, Listener(h, {})),
  })
  const fiber = BrowserHost.mount(Host, {}, root, {
    key: `auth-toasts-${++instance}`,
    head: false,
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
