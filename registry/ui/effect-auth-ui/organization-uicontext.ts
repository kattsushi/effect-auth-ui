import type * as Html from "effect/ui/html/Html"
import { Button } from "../uicontext/components/Button.ts"

export function organizationButtons<Msg>(h: Html.H<Msg>, disabled = false) {
  return {
    primary: Button(h, { type: "submit", tone: "primary" }),
    secondary: Button(h, { type: "button" }).disabled(disabled),
  }
}
