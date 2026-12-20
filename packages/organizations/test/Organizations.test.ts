import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Organizations from "@effect-auth-ui/organizations"
import { Membership } from "../src/Organizations.js"
import { prepareCreation, resolveOptions } from "../dist/internal.js"
import { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const subjectId = SubjectId.make("account")

const denied = <A>(
  effect: Effect.Effect<A, Organizations.Error | Authorization.AuthorizationUnavailable>,
  reason: Organizations.Error["reason"],
) =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(effect)
    expect(Schema.is(Organizations.Error)(error)).toBe(true)
    expect(error).toHaveProperty("reason", reason)
  })

it.effect("defaults preserve selection, enable local admins and leave both limits open", () =>
  Effect.gen(function* () {
    expect(yield* resolveOptions({})).toStrictEqual({
      allowCreation: true,
      organizationLimit: undefined,
      membershipLimit: undefined,
      keepCurrentActiveOrganization: true,
      allowLocalAdminManagement: true,
      allowSlug: false,
    })
    const options = {
      allowCreation: false,
      organizationLimit: 1,
      membershipLimit: Number.MAX_SAFE_INTEGER,
      keepCurrentActiveOrganization: false,
      allowLocalAdminManagement: false,
      allowSlug: true,
    }
    expect(yield* resolveOptions(options)).toStrictEqual(options)
    yield* denied(
      prepareCreation(yield* resolveOptions(options), subjectId, { name: "Team" }),
      "CreationDisabled",
    )
  }),
)

it.effect("invalid limits and malformed switches fail closed", () =>
  Effect.gen(function* () {
    for (const value of [0, -1, 1.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      yield* denied(resolveOptions({ organizationLimit: value }), "InvalidOptions")
      yield* denied(resolveOptions({ membershipLimit: value }), "InvalidOptions")
    }
    for (const key of [
      "allowCreation",
      "keepCurrentActiveOrganization",
      "allowLocalAdminManagement",
      "allowSlug",
    ]) {
      yield* denied(resolveOptions({ [key]: "false" }), "InvalidOptions")
    }
  }),
)

it.effect("each run requires an exact true from the verified subject's current policy", () =>
  Effect.gen(function* () {
    let allowed = true
    const options = yield* resolveOptions({
      allowCreation: (id) => {
        expect(id).toBe(subjectId)
        return Effect.succeed(allowed)
      },
    })
    const create = prepareCreation(options, subjectId, { name: " Team " })
    expect(yield* create).toStrictEqual({ name: "Team" })
    allowed = false
    yield* denied(create, "CreationDisabled")
    allowed = 1 as unknown as boolean
    yield* denied(create, "CreationDisabled")
    const unavailable = new Authorization.AuthorizationUnavailable()
    const offline = yield* resolveOptions({ allowCreation: () => Effect.fail(unavailable) })
    expect(yield* Effect.flip(prepareCreation(offline, subjectId, { name: "Team" }))).toBe(
      unavailable,
    )
  }),
)

it.effect("only a trimmed name and an opt-in URL slug are accepted", () =>
  Effect.gen(function* () {
    const name = String.repeat("x", 120)
    const slug = `a-1${String.repeat("a", 60)}`
    const options = yield* resolveOptions({ allowSlug: true })
    expect(yield* prepareCreation(options, subjectId, { name: ` ${name} `, slug })).toStrictEqual({
      name,
      slug,
    })
    yield* denied(
      prepareCreation(yield* resolveOptions({}), subjectId, { name, slug }),
      "InvalidInput",
    )
    for (const input of [
      { name: " \t" },
      { name: `${name}x` },
      { name, role: "owner" },
      { name, subjectId: "other" },
    ]) {
      yield* denied(prepareCreation(options, subjectId, input), "InvalidInput")
    }
    for (const invalid of ["", "A", "ñ", "-x", "x-", "x--y", "x_y", " a ", `${slug}x`]) {
      yield* denied(prepareCreation(options, subjectId, { name, slug: invalid }), "InvalidInput")
    }
  }),
)

it("organization IDs are nonempty", () => {
  expect(Schema.is(Organizations.OrganizationId)("")).toBe(false)
  expect(Schema.is(Organizations.Organization)({ organizationId: "id", name: "Team" })).toBe(true)
})

it("membership preserves only public identity fields, all optional", () => {
  const member = { subjectId, roles: [], isOwner: false }
  const identity = { name: "Alex", email: "alex@example.test", avatar: "/avatars/alex" }
  const decode = Schema.decodeUnknownSync(Membership)
  expect(decode(member)).toStrictEqual(member)
  expect(decode({ ...member, ...identity, privateData: true })).toStrictEqual({
    ...member,
    ...identity,
  })
})

it("membership carries arbitrary roles independently of ownership", () => {
  const member = Schema.is(Organizations.Membership)
  const roles: Organizations.Roles = ["editor", "billing", "reports reader"]
  for (const isOwner of [true, false]) {
    expect(member({ subjectId, roles, isOwner })).toBe(true)
    expect(member({ subjectId, roles: [], isOwner })).toBe(true)
  }
  expect(member({ subjectId, roles })).toBe(false)
  expect(member({ subjectId, roles: ["editor", "billing", "editor"], isOwner: false })).toBe(false)
})

it("role IDs are bounded, trimmed, safe for Qadi and cannot imply ownership", () => {
  const max: Organizations.RoleId = String.repeat("a", 100)
  expect(Schema.is(Organizations.RoleId)(max)).toBe(true)
  for (const role of [
    "",
    " ",
    " a",
    "a ",
    "a:b",
    "a\u0000b",
    "a\nb",
    "a\u007fb",
    "a\u0085b",
    "owner",
    "OwNeR",
    max + "x",
  ]) {
    expect(Schema.is(Organizations.Roles)(["editor", role]), role).toBe(false)
  }
})

it("the namespaced error is the only error constructor and keeps its Effect tag", () => {
  const reason: Organizations.Error["reason"] = "InvalidInput"
  const error = new Organizations.Error({ reason })
  expect("OrganizationError" in Organizations).toBe(false)
  expect(error._tag).toBe("OrganizationError")
  expect(error.reason).toBe(reason)
})
