import type * as Component from "effect/ui/Component"
import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"
import { showToast, Toaster, type ToastVariant } from "../uicontext/components/Toast.ts"

export function toastRequest(id: string, title: string, variant: ToastVariant) {
  return showToast({ id, title, variant })
}

export function toastHost(
  h: Html.H<never>,
  label: string,
  children: View.Input<never, Component.Shared<"ToastProvider">>,
) {
  return Toaster(h, { label, children })
}
