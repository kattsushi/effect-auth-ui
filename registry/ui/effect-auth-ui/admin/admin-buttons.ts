import type * as Html from "effect/ui/html/Html"

export function adminButtons<Msg>(h: Html.H<Msg>, disabled = false) {
  return { primary: h.button, secondary: h.button.disabled(disabled) }
}
