import type * as Html from "effect/ui/html/Html"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import * as Views from "./account-views.ts"

function controls<Msg>(h: Html.H<Msg>, disabled?: boolean) {
  return {
    // Keep the field uncontrolled: the host reads and clears credentials on submit.
    input: h.input.class(inputVariants()),
    primary: Button(h, { props: { type: "submit", disabled } }),
    reveal: Button(h, { variant: "ghost", size: "icon", props: { type: "button", disabled } }),
    secondary: Button(h, { variant: "outline", props: { type: "button", disabled } }),
  }
}

export function SignIn<Msg>(h: Html.H<Msg>, props: Views.FormProps<Msg>) {
  return Views.SignIn(h, { controls: controls(h, props.pending), ...props })
}

export function SignUp<Msg>(h: Html.H<Msg>, props: Views.FormProps<Msg>) {
  return Views.SignUp(h, { controls: controls(h, props.pending), ...props })
}

export function Session<Msg>(h: Html.H<Msg>, props: Views.SessionProps<Msg>) {
  return Views.Session(h, { controls: controls(h), ...props })
}
