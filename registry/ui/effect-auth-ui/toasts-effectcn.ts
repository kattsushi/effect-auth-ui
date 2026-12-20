import type * as Component from "effect/ui/Component"
import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"
import * as Toast from "effect/ui/kit/Toast"
import { Toaster } from "#ui/toast"

export function toastRequest(id: string, title: string, variant: "success" | "danger" | "neutral") {
  return {
    _tag: "RequestedAdd" as const,
    toast: { id, title, type: variant === "danger" ? "error" : variant },
  }
}

export function toastHost(
  h: Html.H<never>,
  label: string,
  children: View.Input<never, Component.Shared<"ToastProvider">>,
) {
  return Toast.ToastProvider(h, {
    view: (provider) => h.div(children, Toaster(h, provider).attr("aria-label", label)),
  })
}
