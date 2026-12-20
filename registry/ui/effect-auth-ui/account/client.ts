import * as AccountClient from "@effect-auth-ui/account/AccountClient"
import { Client } from "@yielded/auth"
import type * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as String from "effect/String"
import { makeProfile, type fields, type Profile } from "./profile.ts"
import { type Action, Message, type Page, Request } from "./state.ts"
import type { AccountLocalization } from "./account.ts"

type Fields = Readonly<Record<PropertyKey, Schema.Codec<unknown, unknown>>>

type Actions<Id extends string, R extends Fields, C extends Fields> = Profile<
  Id,
  R,
  C
>["AuthApi"]["actions"]

type Definition<Id extends string, R extends Fields, C extends Fields> = Client.ClientDefinition<
  Id,
  Actions<Id, R, C>
>

export function makeAccountClient<Id extends string, R extends Fields, C extends Fields>(
  profile: Profile<Id, R, C>,
  options: { readonly baseUrl: string },
): {
  readonly operations: Effect.Effect<
    ReturnType<typeof bind<Id, R, C>>,
    never,
    Effect.Services<Definition<Id, R, C>>
  >
  readonly layerFetch: Definition<Id, R, C>["layerFetch"]
} {
  const client: Definition<Id, R, C> = Client.make(profile.AuthApi, options)
  const operations = Effect.map(client, ({ auth }) => bind(profile, auth))
  return { operations, layerFetch: client.layerFetch }
}

function bind<Id extends string, R extends Fields, C extends Fields>(
  profile: Profile<Id, R, C>,
  auth: Client.AuthClient<Actions<Id, R, C>>,
) {
  const current = () =>
    auth
      .requireSession()
      .pipe(Effect.map(({ claims }) => ({ _tag: "Authenticated", claims }) as const))
  const restore = () =>
    Effect.gen(function* () {
      const session = yield* auth.getSession()
      if (session === null) return { _tag: "Anonymous" } as const
      return yield* current()
    })
  const signOut = () =>
    Effect.gen(function* () {
      const confirmed = yield* auth.signOut().pipe(
        Effect.match({
          onFailure: () => false,
          onSuccess: (result) => "invalidation" in result && result.invalidation !== "client-only",
        }),
      )
      return AccountClient.signOutOutcome(confirmed, yield* restore())
    })
  const register = (input: typeof profile.RegisterInput.Encoded) =>
    Effect.gen(function* () {
      if (!input.newPassword || !profile.validRegistration(input))
        return { _tag: "InvalidRegistration" } as const
      return yield* auth.register(input).pipe(
        Effect.match({
          onSuccess: () => ({ _tag: "RegistrationAccepted" }) as const,
          onFailure: AccountClient.registrationFailure,
        }),
      )
    })
  const signIn = (input: { readonly email: string; readonly password: string }) =>
    Effect.gen(function* () {
      if (!input.password || !profile.validLogin(input)) return { _tag: "InvalidLogin" } as const
      const result = yield* Effect.result(auth.passwordSignIn(input))
      if (result._tag === "Success") {
        if (result.success._tag === "Authenticated") return yield* current()
        return { _tag: "VerificationRequired" } as const
      }
      const error = result.failure
      if (error._tag === "OperationHttpError") {
        const session = yield* restore()
        return session._tag === "Anonymous" ? ({ _tag: "LoginFailed" } as const) : session
      }
      return AccountClient.loginFailure(error)
    })
  return { restore, signOut, register, signIn }
}

const login = (notice = ""): Page => ({ screen: "login", notice })
const unavailable = (notice: string): Page => ({ screen: "unavailable", notice })
const english = {
  uncertain: "We couldn't check your session. Check your connection and try again.",
  logoutFailed: "Sign-out wasn't confirmed. Check your session before leaving.",
  signedOut: "Signed out.",
  stillSignedIn: "You're still signed in. Try signing out again.",
  invalidRegistration: "Check your name, email and password.",
  registered: "Registration received. Sign in to continue.",
  passwordRejected: "Choose a different password and try again.",
  registrationFailed: "Registration wasn't confirmed. Try signing in or try again later.",
  invalidLogin: "Check your email and password.",
  verificationRequired: "Additional verification is required. Sign-in isn't complete.",
  loginFailed: "Sign-in wasn't confirmed. Try again.",
  loginUnavailable: "Sign-in is unavailable. Try again later.",
}

// Keep credentials inside the execution boundary. No name or input handler on
// password fields; the client takes the encoded payload, not the decoded model.
function read(id: string) {
  const input = document.getElementById(id)
  if (!(input instanceof HTMLInputElement)) return ""
  const value = input.value
  if (id === "password") input.value = ""
  return value
}

function readRegistration(): typeof fields.registration.Encoded {
  return { displayName: String.trim(read("displayName")) }
}

export type RequestOptions = AccountLocalization & {
  readonly initialScreen?: "login" | "register"
  readonly onLogoutStart?: () => void
  readonly onAuthenticated?: (claims: typeof fields.claims.Type) => void
  readonly onNotice?: (message: string) => void
  readonly onRequestSettled?: (screen: Page["screen"]) => void
}

export function createRequests(
  {
    messages,
    initialScreen,
    onLogoutStart,
    onAuthenticated,
    onNotice,
    onRequestSettled,
  }: RequestOptions = {},
  namespace?: string,
) {
  const profile = makeProfile(namespace)
  const text = { ...english, ...messages?.requests }
  const client = makeAccountClient(profile, { baseUrl: window.location.origin })
  return Request.toLayer(
    Effect.map(client.operations, (account) => {
      const run = (action: Action) =>
        Effect.gen(function* () {
          if (action === "restore") {
            const session = yield* account.restore()
            return session._tag === "Anonymous"
              ? { screen: initialScreen ?? "login", notice: "" }
              : { screen: "dashboard" as const, claims: session.claims, notice: "" }
          }
          if (action === "logout") {
            onLogoutStart?.()
            const result = yield* account.signOut()
            if (result._tag === "StillSignedIn")
              return {
                screen: "dashboard" as const,
                claims: result.claims,
                notice: text.stillSignedIn,
              }
            if (result._tag !== "SignedOut") return login(text.logoutFailed)
            onNotice?.(text.signedOut)
            return login(onNotice ? "" : text.signedOut)
          }
          const email = String.trim(read("email"))
          const password = read("password")
          if (action === "register") {
            const result = yield* account.register({
              requestId: crypto.randomUUID(),
              email,
              newPassword: password,
              registration: readRegistration(),
            })
            if (result._tag === "RegistrationAccepted") return login(text.registered)
            const notices = {
              InvalidRegistration: text.invalidRegistration,
              PasswordRejected: text.passwordRejected,
              RegistrationFailed: text.registrationFailed,
            }
            return { screen: "register" as const, notice: notices[result._tag] }
          }
          const result = yield* account.signIn({ email, password })
          if (result._tag === "Authenticated")
            return { screen: "dashboard" as const, claims: result.claims, notice: "" }
          const notices = {
            InvalidLogin: text.invalidLogin,
            VerificationRequired: text.verificationRequired,
            LoginFailed: text.loginFailed,
            LoginUnavailable: text.loginUnavailable,
          }
          return login(notices[result._tag])
        })

      return ({ action, id }) =>
        run(action).pipe(
          Effect.orElseSucceed(() =>
            unavailable(action === "logout" ? text.logoutFailed : text.uncertain),
          ),
          Effect.tap((outcome) =>
            Effect.sync(() => {
              onRequestSettled?.(outcome.screen)
              if (outcome.screen === "dashboard") onAuthenticated?.(outcome.claims)
            }),
          ),
          Effect.map((outcome) => Message.Settled({ id, outcome })),
        )
    }),
  ).pipe(Layer.provide(client.layerFetch))
}
