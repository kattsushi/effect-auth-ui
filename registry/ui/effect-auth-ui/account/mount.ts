import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import { Account, createAccount, type AccountOptions } from "./account.ts"
import { createRequests, type RequestOptions } from "./client.ts"

export type MountOptions = RequestOptions &
  AccountOptions & {
    readonly classes?: Record<string, string | undefined>
    readonly namespace?: string
  }

// Native validation never sends credentials into messages or the inspector.
function fieldValidity(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const message = input.dataset["fieldError"]
  if (!message || (event.type === "input" && !input.validity.valid)) return
  const error = document.getElementById(input.id + "-error")
  if (!error) return
  if (event.type === "invalid") {
    error.textContent = message
    error.hidden = false
    input.setAttribute("aria-invalid", "true")
    input.setAttribute("aria-describedby", error.id)
  } else if (!error.hidden) {
    input.removeAttribute("aria-invalid")
    input.removeAttribute("aria-describedby")
    error.hidden = true
    error.textContent = ""
  }
}

export function mountAccount({ classes = {}, namespace, ...localization }: MountOptions = {}) {
  const root = document.getElementById("app")
  if (root) {
    root.replaceChildren()
    if (localization.switchHref) {
      root.addEventListener("invalid", fieldValidity, true)
      root.addEventListener("input", fieldValidity)
    }
    const component =
      localization.messages ||
      localization.switchHref ||
      localization.minimumPasswordLength !== undefined
        ? createAccount(localization)
        : Account
    BrowserHost.mount(component, classes, root).pipe(
      Layer.provide(createRequests(localization, namespace)),
      Layer.launch,
      Effect.catch(() =>
        Effect.sync(() => {
          root.textContent =
            localization.messages?.host?.startupFailed ??
            "Unable to start the app. Reload to try again."
        }),
      ),
      Effect.runFork,
    )
  }
}
