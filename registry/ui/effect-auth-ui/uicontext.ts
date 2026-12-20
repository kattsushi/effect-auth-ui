import type * as Html from "effect/ui/html/Html"
import { Button } from "../uicontext/components/Button.ts"
import { Input } from "../uicontext/components/FormControls.ts"
import * as Views from "./account-views.ts"

function controls<Msg>(h: Html.H<Msg>) {
  return {
    input: Input(h),
    primary: Button(h, { type: "submit", tone: "primary" }),
    reveal: Button(h, { type: "button", iconOnly: true, emphasis: "ghost" }),
    secondary: Button(h, { type: "button" }),
  }
}

export function SignIn<Msg>(h: Html.H<Msg>, props: Views.FormProps<Msg>) {
  return Views.SignIn(h, { controls: controls(h), ...props })
}

export function SignUp<Msg>(h: Html.H<Msg>, props: Views.FormProps<Msg>) {
  return Views.SignUp(h, { controls: controls(h), ...props })
}

export function Session<Msg>(h: Html.H<Msg>, props: Views.SessionProps<Msg>) {
  return Views.Session(h, { controls: controls(h), ...props })
}
