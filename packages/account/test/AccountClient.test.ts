/// <reference lib="dom" />
import * as AccountClient from "@effect-auth-ui/account/AccountClient"
import { expect, it, vi } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { makeProfile } from "../../../registry/ui/effect-auth-ui/account/profile.ts"
import { makeAccountClient } from "../../../registry/ui/effect-auth-ui/account/client.ts"

const profile = makeProfile("custom", {
  registration: Schema.Struct({ company: Schema.NonEmptyString }),
  claims: Schema.Struct({ team: Schema.String }),
})
const client = makeAccountClient(profile, { baseUrl: "https://example.test" })

it("does not infer server invalidation from a missing cookie or ignore a live session", () => {
  const anonymous = { _tag: "Anonymous" } as const
  expect(AccountClient.signOutOutcome(false, anonymous)).toStrictEqual({
    _tag: "SignOutUnconfirmed",
  })
  expect(AccountClient.signOutOutcome(true, anonymous)).toStrictEqual({ _tag: "SignedOut" })
  const claims = { team: "Studio" }
  expect(AccountClient.signOutOutcome(true, { _tag: "Authenticated", claims })).toStrictEqual({
    _tag: "StillSignedIn",
    claims,
  })
})

const spyOnFetch = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(globalThis, "fetch")),
  (spy) => Effect.sync(() => spy.mockRestore()),
)

it.effect("invalid registration and sign-in never reach the transport", () =>
  Effect.gen(function* () {
    const fetch = yield* spyOnFetch
    fetch.mockImplementation(() => {
      throw new Error("Unexpected request")
    })
    const account = yield* client.operations
    const rejected = yield* account.register({
      requestId: "4afe6276-8f3b-49a6-b4dc-0a989a2426b3",
      email: "person@example.test",
      newPassword: "synthetic-test-value",
      registration: { company: "" },
    })
    expect(rejected).toStrictEqual({ _tag: "InvalidRegistration" })
    expect(yield* account.signIn({ email: "person@example.test", password: "" })).toStrictEqual({
      _tag: "InvalidLogin",
    })
    expect(fetch).toHaveBeenCalledTimes(0)
  }).pipe(Effect.provide(client.layerFetch)),
)

it.effect("registration sends encoded custom fields once and does not log in", () =>
  Effect.gen(function* () {
    const fetch = yield* spyOnFetch
    fetch.mockResolvedValue(
      Response.json({ _tag: "Success", value: { _tag: "RegistrationAccepted" } }),
    )
    const account = yield* client.operations
    const result = yield* account.register({
      requestId: "4afe6276-8f3b-49a6-b4dc-0a989a2426b3",
      email: "person@example.test",
      newPassword: "synthetic-test-value",
      registration: { company: "Studio" },
    })
    expect(result).toStrictEqual({ _tag: "RegistrationAccepted" })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [args] = fetch.mock.calls
    if (!args) return expect.fail("Missing registration request")
    const body: unknown = yield* Effect.promise(() => new Request(...args).json())
    const { payload } = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ payload: profile.RegisterInput }),
    )(body)
    expect(payload.registration.company).toBe("Studio")
  }).pipe(Effect.provide(client.layerFetch)),
)
