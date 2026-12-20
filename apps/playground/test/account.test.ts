import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Record from "effect/Record"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { AuthApi, RegisterInput, RegisterResult } from "../src/contract/account.ts"

describe("account contract", () => {
  it.effect("decodes a valid registration with a redacted password", () =>
    Effect.gen(function* () {
      const payload = yield* Schema.decodeEffect(RegisterInput)({
        requestId: "4afe6276-8f3b-49a6-b4dc-0a989a2426b3",
        email: "member@example.test",
        newPassword: "synthetic-registration-value",
        registration: { displayName: "Member" },
      })
      expect(Redacted.isRedacted(payload.newPassword)).toBe(true)
      expect(Inspectable.toStringUnknown(payload.newPassword)).not.toContain(
        "synthetic-registration-value",
      )
      expect(payload.registration.displayName).toBe("Member")
    }),
  )

  it("does not treat registration acceptance as an authenticated session", () => {
    const receipt = RegisterResult.make({})
    expect(receipt).toEqual({ _tag: "RegistrationAccepted" })
    expect(Schema.is(AuthApi.sessions.CompletionResult)(receipt)).toBe(false)
    expect(Schema.is(AuthApi.sessions.Session)(receipt)).toBe(false)
  })

  it("exposes separate account actions and the native session operations", () => {
    expect([...Record.keys(AuthApi.actions)].sort()).toEqual([
      "beginEmailAddress",
      "completeEmailVerification",
      "getSession",
      "passwordSignIn",
      "register",
      "renewSession",
      "requestEmailVerification",
      "requireSession",
      "signOut",
    ])
    expect(AuthApi.actions.passwordSignIn.method).toBe("signIn")
    expect(AuthApi.actions.register.route.operation.replay).toBe("idempotent")
  })
})
