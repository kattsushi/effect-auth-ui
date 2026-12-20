import type * as Html from "effect/ui/html/Html"
import { Button } from "#ui/button"

export function organizationButtons<Msg>(h: Html.H<Msg>, disabled = false) {
  return {
    primary: Button(h, { props: { type: "submit" } }),
    secondary: Button(h, { variant: "outline", props: { type: "button", disabled } }),
  }
}
