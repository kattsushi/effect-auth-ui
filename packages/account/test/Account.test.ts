import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { makeProfile } from "../../../registry/ui/effect-auth-ui/account/profile.ts"

const input = {
  requestId: "4afe6276-8f3b-49a6-b4dc-0a989a2426b3",
  email: "person@example.test",
  newPassword: "synthetic-test-value",
  registration: { displayName: "Taylor" },
}

it.effect("the standard profile preserves password registration and verification semantics", () =>
  Effect.gen(function* () {
    const { AuthApi, RegisterInput, validLogin, validRegistration } = makeProfile("example")
    const payload = yield* Schema.decodeEffect(RegisterInput)(input)
    expect(payload.registration.displayName).toBe("Taylor")
    expect(Redacted.isRedacted(payload.newPassword)).toBe(true)
    expect(validRegistration(input)).toBe(true)
    expect(validRegistration({ ...input, registration: { displayName: " " } })).toBe(false)
    expect(validLogin({ email: input.email, password: input.newPassword })).toBe(true)
    expect(validLogin({})).toBe(false)
    expect(AuthApi.namespace).toBe("example")
    expect(AuthApi.actions.register.route.operation.replay).toBe("idempotent")
    expect(AuthApi.actions.completeEmailVerification.route.operation.replay).toBe("single-use")
  }),
)

it.effect("the registration fields do not become session claims", () =>
  Effect.gen(function* () {
    const profile = makeProfile("custom", {
      registration: Schema.Struct({ inviteCode: Schema.NonEmptyString }),
      claims: Schema.Struct({ team: Schema.String }),
    })
    const registration = { inviteCode: "demo" }
    const custom = { ...input, registration }
    expect(profile.validRegistration(input)).toBe(false)
    expect(profile.validRegistration(custom)).toBe(true)
    const decoded = yield* Schema.decodeEffect(
      profile.AuthApi.actions.register.route.operation.rpc.payloadSchema,
    )(custom)
    const code: string = decoded.registration.inviteCode
    expect(code).toBe(registration.inviteCode)
    const claims = yield* Schema.decodeEffect(profile.AuthApi.claims)({
      ...registration,
      team: "Studio",
    })
    const team: string = claims.team
    expect(team).toBe("Studio")
    expect(claims).toStrictEqual({ team: "Studio" })
    // @ts-expect-error Registration-only fields are not session claims.
    expect(claims.inviteCode).toBe(undefined)
  }),
)
