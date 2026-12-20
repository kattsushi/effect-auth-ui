import type * as Html from "effect/ui/html/Html"

type Classes = Partial<
  Record<
    "form" | "label" | "input" | "primary" | "secondary" | "details" | "value",
    string | undefined
  >
>

interface Controls<Msg> {
  readonly input: Html.H<Msg>["input"]
  readonly primary: ReturnType<Html.H<Msg>["button"]["class"]>
  readonly reveal?: ReturnType<Html.H<Msg>["button"]["class"]>
  readonly secondary: ReturnType<Html.H<Msg>["button"]["class"]>
}

export interface FormProps<Msg> {
  readonly messages?: {
    readonly displayName?: string
    readonly email?: string
    readonly password?: string
    readonly submit?: string
    readonly switchMode?: string
    readonly switchPrompt?: string
    readonly showPassword?: string
    readonly hidePassword?: string
    readonly invalidName?: string
    readonly invalidEmail?: string
    readonly missingPassword?: string
    readonly shortPassword?: string
  }
  readonly controls?: Controls<Msg>
  readonly submit: Msg
  readonly switchMode: Msg
  readonly minimumPasswordLength?: number
  readonly switchHref?: string
  readonly passwordVisible?: boolean
  readonly togglePassword?: Msg
  readonly pending?: boolean
  readonly classes?: Classes
  readonly idPrefix?: string
}

export function SignIn<Msg>(h: Html.H<Msg>, props: FormProps<Msg>) {
  return credentials(h, props, "login")
}

export function SignUp<Msg>(h: Html.H<Msg>, props: FormProps<Msg>) {
  return credentials(h, props, "register")
}

function credentials<Msg>(
  h: Html.H<Msg>,
  {
    controls,
    submit,
    switchMode,
    switchHref,
    minimumPasswordLength,
    passwordVisible,
    togglePassword,
    pending = false,
    classes: css = {},
    idPrefix = "",
    messages = {},
  }: FormProps<Msg>,
  mode: "login" | "register",
) {
  const register = mode === "register"
  // The host reads and clears unnamed fields in its command, never in a message.
  const field = (
    name: string,
    label: string,
    type: string,
    autocomplete: string,
    max: number,
    error: string,
  ) => {
    const id = idPrefix + name
    const password = name === "password"
    const input = (controls?.input ?? h.input.class(css.input))
      .attrs({
        id,
        type: password && passwordVisible ? "text" : type,
        autocomplete,
        placeholder: type === "email" ? "m@example.com" : label,
        maxlength: String(max),
        required: "",
        minlength:
          password && register && minimumPasswordLength !== undefined
            ? String(minimumPasswordLength)
            : undefined,
        ...(switchHref
          ? {
              "data-field-error": error,
              pattern: name === "displayName" ? ".*\\S.*" : undefined,
            }
          : {}),
      })
      .disabled(pending)
    const caption = h.label.class(css.label).attr("for", id)
    if (!switchHref) return caption.children(label, input)
    const toggle =
      password && controls?.reveal && togglePassword !== undefined
        ? controls.reveal
            .attr("aria-controls", id)
            .disabled(pending)
            .on("click", togglePassword)
            .children(
              h.svg
                .attrs({
                  "aria-hidden": "true",
                  viewBox: "0 0 24 24",
                  width: "18",
                  height: "18",
                  fill: "none",
                  stroke: "currentColor",
                  "stroke-width": "2",
                })
                .children(
                  h.path.attr("d", "M2 12 Q12 -3 22 12 Q12 27 2 12Z"),
                  h.circle.attrs({ cx: "12", cy: "12", r: "3" }),
                  passwordVisible && h.path.attr("d", "M3 3 21 21"),
                ),
              h.span.children(
                passwordVisible
                  ? (messages.hidePassword ?? "Hide password")
                  : (messages.showPassword ?? "Show password"),
              ),
            )
        : null
    return h.div
      .class("auth-field")
      .children(
        caption.children(label),
        toggle ? h.div.class("auth-password").children(input, toggle) : input,
        h.span.attrs({ id: id + "-error", hidden: "", role: "alert" }),
      )
  }
  return h.form
    .key(mode)
    .class(css.form)
    .attr("method", "post")
    .on("submit", submit)
    .children(
      register &&
        field(
          "displayName",
          messages.displayName ?? "Display name",
          "text",
          "name",
          80,
          messages.invalidName ?? "Enter a display name.",
        ),
      field(
        "email",
        messages.email ?? "Email",
        "email",
        "username",
        320,
        messages.invalidEmail ?? "Enter a valid email address.",
      ),
      field(
        "password",
        messages.password ?? "Password",
        "password",
        register ? "new-password" : "current-password",
        register ? 4096 : 65536,
        register
          ? (messages.shortPassword ?? "Check the password requirements.")
          : (messages.missingPassword ?? "Enter your password."),
      ),
      (controls?.primary ?? h.button.class(css.primary))
        .attr("type", "submit")
        .disabled(pending)
        .children(messages.submit ?? (register ? "Create account" : "Sign in")),
      switchHref
        ? h.p.class("auth-switch").children(
            messages.switchPrompt ??
              (register ? "Already have an account?" : "Don't have an account?"),
            " ",
            h.a
              .attrs({
                href: pending ? undefined : switchHref,
                "aria-disabled": pending ? "true" : undefined,
              })
              .children(messages.switchMode ?? (register ? "Sign in" : "Create account")),
          )
        : (controls?.secondary ?? h.button.class(css.secondary))
            .attr("type", "button")
            .disabled(pending)
            .on("click", switchMode)
            .children(messages.switchMode ?? (register ? "Back to sign in" : "Create account")),
    )
}

export interface SessionProps<Msg> {
  readonly messages?: {
    readonly displayName?: string
    readonly email?: string
    readonly signOut?: string
  }
  readonly controls?: Pick<Controls<Msg>, "primary">
  readonly displayName: string
  readonly email: string
  readonly signOut: Msg
  readonly classes?: Classes
}

export function Session<Msg>(
  h: Html.H<Msg>,
  { controls, displayName, email, signOut, messages = {}, classes: css = {} }: SessionProps<Msg>,
) {
  return h.form
    .key("dashboard")
    .class(css.form)
    .attr("method", "post")
    .on("submit", signOut)
    .children(
      h.dl
        .class(css.details)
        .children(
          h.dt(messages.displayName ?? "Display name"),
          h.dd.class(css.value).children(displayName),
          h.dt(messages.email ?? "Email"),
          h.dd.class(css.value).children(email),
        ),
      (controls?.primary ?? h.button.class(css.primary))
        .attr("type", "submit")
        .children(messages.signOut ?? "Sign out"),
    )
}
