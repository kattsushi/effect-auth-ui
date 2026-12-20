import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Schema from "effect/Schema"
import { Claims, validRegistration } from "../contract/account.ts"
import * as HtmlLocator from "effect/ui/html/testing/HtmlLocator"
import * as HtmlScene from "effect/ui/html/testing/HtmlScene"
import * as Story from "effect/ui/testing/Story"
import * as HtmlCommand from "effect/ui/html/HtmlCommand"
import { accountEs } from "./account-es.ts"
import {
  Account,
  createAccount,
  Message,
  Request,
} from "../../../../registry/ui/effect-auth-ui/account/account.ts"

it.effect("scopes account overrides to one mount and falls back to English", () =>
  Effect.gen(function* () {
    const customized = createAccount({
      messages: { host: { checking: "Restoring…" }, signIn: { submit: "Continue" } },
    })
    const scene = yield* HtmlScene.make(customized, {})
    scene
      .expect(HtmlLocator.role("heading"))
      .toHaveText("Restoring…")
      .resolve(Request, Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.label("Password"))
      .toHaveAttribute("name", false)
      .click(HtmlLocator.role("button", { name: "Continue" }))
      .expect(HtmlLocator.role("status"))
      .toHaveText("Signing in…")
      .resolve(Request, Message.Settled({ id: 2, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
    const english = yield* HtmlScene.make(Account, {})
    english
      .expect(HtmlLocator.role("heading"))
      .toHaveText("Checking session…")
      .resolve(Request, Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.role("button", { name: "Sign in" }))
      .toBeDisabled(false)
  }),
)

it.effect("localizes account screens and progress without changing the action or identity", () =>
  Effect.gen(function* () {
    const component = createAccount({ locale: "es", messages: accountEs })
    const scene = yield* HtmlScene.make(component, {})
    const claims = yield* Schema.decodeEffect(Claims)({
      displayName: "Member",
      email: "member@example.test",
    })
    scene
      .expect(HtmlLocator.role("heading"))
      .toHaveText("Comprobando la sesión…")
      .resolve(Request, Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.label("Contraseña"))
      .toHaveAttribute("name", false)
      .click(HtmlLocator.role("button", { name: "Crear cuenta" }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.label("Nombre para mostrar"))
      .toHaveAttribute("autocomplete", "name")
      .expect(HtmlLocator.role("status"))
      .toHaveText("Usa al menos 15 caracteres para la contraseña.")
      .click(HtmlLocator.role("button", { name: "Volver a iniciar sesión" }))
      .resolve(HtmlCommand.Focus, { found: true })
      .click(HtmlLocator.role("button", { name: "Iniciar sesión" }))
      .expectExact(Request.make({ id: 2, action: "login" }))
      .expect(HtmlLocator.role("status"))
      .toHaveText("Iniciando sesión…")
      .resolve(
        Request,
        Message.Settled({ id: 2, outcome: { screen: "dashboard", claims, notice: "" } }),
      )
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.role("main"))
      .toHaveText(
        "Panel de controlNombre para mostrarMemberCorreo electrónicomember@example.testCerrar sesión",
      )
      .click(HtmlLocator.role("button", { name: "Cerrar sesión" }))
      .expectExact(Request.make({ id: 3, action: "logout" }))
      .expect(HtmlLocator.role("heading"))
      .toHaveText("Cerrando la sesión…")
      .resolve(
        Request,
        Message.Settled({
          id: 3,
          outcome: { screen: "unavailable", notice: accountEs.requests.logoutFailed },
        }),
      )
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.role("status"))
      .toHaveText(accountEs.requests.logoutFailed)
      .click(HtmlLocator.role("button", { name: "Volver a comprobar la sesión" }))
      .expectExact(Request.make({ id: 4, action: "restore" }))
      .resolve(Request, Message.Settled({ id: 4, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
  }),
)

it("validates against the native registration schema without returning credentials", () => {
  const input = {
    requestId: crypto.randomUUID(),
    email: "member@example.test",
    registration: { displayName: "Member" },
    newPassword: crypto.randomUUID(),
  }
  expect(validRegistration(input)).toBe(true)
  expect(validRegistration({ ...input, registration: { displayName: " " } })).toBe(false)
  const rejected = validRegistration({ ...input, newPassword: input.newPassword.repeat(130) })
  expect(rejected).toBe(false)
  expect(Inspectable.toStringUnknown(rejected).includes(input.newPassword)).toBe(false)
})

it.effect(
  "issues only the selected action, ignores duplicate and stale messages, then requires login",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(Account, {})
      story
        .expectExact(Request.make({ action: "restore", id: 1 }))
        .resolve(Request, Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.Switch())
        .resolve(HtmlCommand.Focus, { found: true })
        .send(Message.Submit())
        .expectExact(Request.make({ action: "register", id: 2 }))
        .keepPending(Request)
        .send(Message.Submit())
        .send(Message.Switch())
        .send(Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
      expect(story.model.pending).toBe(true)
      expect(story.model.page.screen).toBe("register")
      story
        .resolve(
          Request,
          Message.Settled({
            id: 2,
            outcome: { screen: "login", notice: "Registration received. Sign in to continue." },
          }),
        )
        .resolve(HtmlCommand.Focus, { found: true })
      expect(story.model.pending).toBe(false)
      expect(story.model.page.screen).toBe("login")
      story
        .send(Message.Submit())
        .expectExact(Request.make({ action: "login", id: 3 }))
        .resolve(
          Request,
          Message.Settled({ id: 3, outcome: { screen: "unavailable", notice: "Try again." } }),
        )
        .resolve(HtmlCommand.Focus, { found: true })
      expect(story.model.page.screen).toBe("unavailable")
      story
        .send(Message.Submit())
        .expectExact(Request.make({ action: "restore", id: 4 }))
        .resolve(Request, Message.Settled({ id: 4, outcome: { screen: "login", notice: "" } }))
        .resolve(HtmlCommand.Focus, { found: true })
      expect(story.model.page.screen).toBe("login")
    }),
)

it.effect("submits a credential-free command and announces progress and rejection", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Account, {})
    scene
      .resolve(Request, Message.Settled({ id: 1, outcome: { screen: "login", notice: "" } }))
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.label("Password"))
      .toHaveAttribute("name", false)
      .expect(HtmlLocator.label("Password"))
      .toHaveAttribute("type", "password")
      .click(HtmlLocator.role("button", { name: "Sign in" }))
      .expectExact(Request.make({ id: 2, action: "login" }))
      .expect(HtmlLocator.label("Password"))
      .toBeDisabled()
      .expect(HtmlLocator.role("button", { name: "Create account" }))
      .toBeDisabled()
      .expect(HtmlLocator.role("status"))
      .toHaveText("Signing in…")
    scene
      .resolve(
        Request,
        Message.Settled({
          id: 2,
          outcome: { screen: "login", notice: "Check your email and password." },
        }),
      )
      .resolve(HtmlCommand.Focus, { found: true })
      .expect(HtmlLocator.label("Password"))
      .toBeDisabled(false)
      .expect(HtmlLocator.role("status"))
      .toHaveText("Check your email and password.")
  }),
)

it.effect(
  "hides protected claims immediately on logout and keeps uncertainty distinct from success",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(Account, {})
      const claims = yield* Schema.decodeEffect(Claims)({
        displayName: "Member",
        email: "member@example.test",
      })
      story
        .resolve(
          Request,
          Message.Settled({
            id: 1,
            outcome: { screen: "dashboard", claims, notice: "" },
          }),
        )
        .resolve(HtmlCommand.Focus, { found: true })
      expect(story.model.page.screen).toBe("dashboard")
      story.send(Message.Submit()).expectExact(Request.make({ id: 2, action: "logout" }))
      expect(story.model.pending).toBe(true)
      expect("claims" in story.model.page).toBe(false)
      story
        .resolve(
          Request,
          Message.Settled({
            id: 2,
            outcome: { screen: "unavailable", notice: "Sign-out wasn't confirmed." },
          }),
        )
        .resolve(HtmlCommand.Focus, { found: true })
      expect(story.model.page.screen).toBe("unavailable")
      expect(story.model.page.notice).toBe("Sign-out wasn't confirmed.")
    }),
)
