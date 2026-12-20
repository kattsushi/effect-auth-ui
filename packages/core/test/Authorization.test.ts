import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

function expectDenied(error: unknown): asserts error is Authorization.PermissionDenied {
  expect(Schema.is(Authorization.PermissionDenied)(error)).toBe(true)
}

it("retains the authorization service key", () => {
  expect(Authorization.Service.key).toBe("@effect-auth-ui/core/Authorization/Service")
})

const actor = SubjectId.make("a")
const global = { action: "read", scope: { _tag: "Global" } } as const
const org = (organizationId: string): Authorization.Permission => ({
  action: "read",
  scope: { _tag: "Organization", organizationId },
})

it.effect("checks the verified subject and current decision on every execution", () =>
  Effect.gen(function* () {
    let allowed = true
    const request = { ...global, subjectId: "other", claims: { admin: true } }
    const program = Authorization.requirePermission(actor, request).pipe(
      Effect.provideService(Authorization.Service, {
        check: (subjectId, permission) => {
          expect(subjectId).toBe(actor)
          expect(permission).toStrictEqual(global)
          return Effect.succeed(allowed)
        },
      }),
    )
    expect(yield* program).toBe(undefined)
    allowed = false
    const denied = yield* Effect.flip(program)
    expectDenied(denied)
    expect(denied.subjectId).toBe(actor)
    expect(denied.permission).toStrictEqual(global)
  }),
)

it.effect("a grant for one organization cannot authorize another", () =>
  Effect.gen(function* () {
    const run = (id: string) =>
      Authorization.requirePermission(actor, org(id)).pipe(
        Effect.provideService(Authorization.Service, {
          check: (_, { scope }) =>
            Effect.succeed(scope._tag === "Organization" && scope.organizationId === "one"),
        }),
      )
    yield* run("one")
    const denied = yield* Effect.flip(run("two"))
    expectDenied(denied)
    expect(denied.permission).toStrictEqual(org("two"))
  }),
)

it.effect("propagates an unavailable policy rather than granting access", () =>
  Effect.gen(function* () {
    const unavailable = new Authorization.AuthorizationUnavailable()
    const result = Authorization.requirePermission(actor, global).pipe(
      Effect.provideService(Authorization.Service, { check: () => Effect.fail(unavailable) }),
      Effect.flip,
    )
    expect(yield* result).toBe(unavailable)
  }),
)

it.effect("only organization scope takes a nonempty organization ID", () =>
  Effect.sync(() => {
    const valid = Schema.is(Authorization.Permission)
    expect(valid(global)).toBe(true)
    expect(valid(org("one"))).toBe(true)
    expect(valid(org(""))).toBe(false)
    expect(valid({ ...global, scope: { _tag: "Organization" } })).toBe(false)
    expect(valid({ ...global, scope: { _tag: "Global", organizationId: "one" } })).toBe(false)
    expect(valid({ ...global, action: "" })).toBe(false)
  }),
)
