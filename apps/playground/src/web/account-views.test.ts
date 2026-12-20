import { it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as Locator from "effect/ui/testing/Locator"
import * as Html from "effect/ui/html/Html"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import { Session, SignIn, SignUp } from "../../../../registry/ui/effect-auth-ui/account-views.ts"

it.effect("allows a standalone sign-in label override without changing sign-up defaults", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, { password: "Passphrase" })
    scene
      .expect(HtmlLocator.label("Passphrase"))
      .toHaveAttribute("name", false)
      .click(HtmlLocator.role("button", { name: "Create account" }))
      .expect(HtmlLocator.label("Password"))
      .toHaveAttribute("autocomplete", "new-password")
  }),
)

const Intent = UiSchema.TaggedEnum({ Enter: {}, Join: {}, Leave: {} })
const Host = Html.component({
  name: "IndependentHost",
  props: Schema.Struct({ password: Schema.optional(Schema.String) }),
  model: Schema.Literals(["login", "join", "member"]),
  message: Intent,
}).make({
  init: () => "login" as const,
  update: (_, message) => {
    switch (message._tag) {
      case "Enter":
        return "member" as const
      case "Join":
        return "join" as const
      case "Leave":
        return "login" as const
    }
  },
  view: (h, screen) => {
    const controls = {
      input: h.input.attr("data-control", "field"),
      primary: h.button.attr("data-control", "action"),
      secondary: h.button.attr("data-control", "switch"),
    }
    switch (screen) {
      case "login":
        return SignIn(h, {
          messages: h.props.password ? { password: h.props.password } : {},
          controls,
          submit: Intent.Enter(),
          switchMode: Intent.Join(),
        })
      case "join":
        return SignUp(h, { controls, submit: Intent.Enter(), switchMode: Intent.Leave() })
      case "member":
        return Session(h, {
          controls,
          displayName: "Reader",
          email: "reader@example.test",
          signOut: Intent.Leave(),
        })
    }
  },
})

it.effect("renders the account views with another host's messages and no auth client", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Host, {})
    const password = HtmlLocator.label("Password")
    const button = (name: string) => HtmlLocator.role("button", { name })
    scene
      .expect(HtmlLocator.label("Email"))
      .toHaveAttribute("data-control", "field")
      .expect(password)
      .toHaveAttribute("data-control", "field")
      .expect(button("Sign in"))
      .toHaveAttribute("data-control", "action")
      .expect(button("Create account"))
      .toHaveAttribute("data-control", "switch")
      .expect(password)
      .toHaveAttribute("autocomplete", "current-password")
      .expect(password)
      .toHaveAttribute("name", false)
      .click(button("Create account"))
      .expect(HtmlLocator.label("Display name"))
      .toHaveAttribute("autocomplete", "name")
      .expect(HtmlLocator.label("Display name"))
      .toHaveAttribute("data-control", "field")
      .expect(password)
      .toHaveAttribute("autocomplete", "new-password")
      .expect(password)
      .toHaveAttribute("name", false)
      .click(button("Create account"))
      .expect(Locator.text("Reader"))
      .toHaveText("Reader")
      .expect(button("Sign out"))
      .toHaveAttribute("data-control", "action")
      .click(button("Sign out"))
      .expect(password)
      .toHaveAttribute("autocomplete", "current-password")
      .click(button("Sign in"))
      .expect(Locator.text("Reader"))
      .toHaveText("Reader")
      .expect(button("Sign out"))
      .toBeDisabled(false)
  }),
)
