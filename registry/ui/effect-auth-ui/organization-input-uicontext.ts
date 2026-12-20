import type * as Html from "effect/ui/html/Html"
import { Input } from "../uicontext/components/FormControls.ts"

export function organizationInput<Msg>(h: Html.H<Msg>) {
  return Input(h)
}
