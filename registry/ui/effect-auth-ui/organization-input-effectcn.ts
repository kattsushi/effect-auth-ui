import type * as Html from "effect/ui/html/Html"
import { inputVariants } from "#ui/input"

export function organizationInput<Msg>(h: Html.H<Msg>) {
  return h.input.class(inputVariants())
}
