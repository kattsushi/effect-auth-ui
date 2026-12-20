import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SessionId } from "@yielded/auth/Sessions"
import {
  initializeMembership,
  makeMembership,
  type Options,
} from "../../../registry/server/organizations/membership.ts"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"

const actor = SubjectId.make("member")
const view = (organizationId: string): Authorization.Permission => ({
  action: "members.read",
  scope: { _tag: "Organization", organizationId },
})
const definitions = [
  { id: "reader", actions: ["members.read"], inherits: [] },
  { id: "support", actions: [], inherits: ["reader"] },
]

const membership = (loadRoles: NonNullable<Options<never, never>["loadRoles"]>) =>
  makeMembership({
    requireSession: Effect.succeed({ subjectId: actor, sessionId: SessionId.make("session") }),
    isActive: (id) => {
      expect(id).toBe(actor)
      return Effect.succeed(true)
    },
    loadRoles,
  })

it.effect(
  "loads the verified actor's current scope on every execution and delegates inheritance",
  () =>
    Effect.gen(function* () {
      yield* initializeMembership
      const team = yield* membership(() => Effect.succeed(definitions))
      const { organizationId: a } = yield* team.create({ name: "A" })
      const { organizationId: b } = yield* team.create({ name: "B" })
      yield* team.changeRoles(a, actor, ["support"])
      const run = (permission: Authorization.Permission) =>
        Authorization.requirePermission(actor, permission).pipe(Effect.provide(team.authorization))
      const read = run(view(a))
      yield* read
      expect((yield* Effect.flip(run(view(b))))._tag).toBe("PermissionDenied")
      expect((yield* Effect.flip(run({ ...view(a), action: "members.delete" })))._tag).toBe(
        "PermissionDenied",
      )
      expect((yield* Effect.flip(run({ ...view(a), action: "members:read" })))._tag).toBe(
        "PermissionDenied",
      )
      yield* team.changeRoles(a, actor, [])
      expect((yield* Effect.flip(read))._tag).toBe("PermissionDenied")
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)

it.effect("an organization token cannot satisfy a global action of the same name", () =>
  Effect.gen(function* () {
    yield* initializeMembership
    const team = yield* membership(() => Effect.succeed(definitions))
    const { organizationId } = yield* team.create({ name: "A" })
    yield* team.changeRoles(organizationId, actor, ["support"])
    const global = Authorization.requirePermission(actor, {
      scope: { _tag: "Global" },
      action: "members.read",
    })
    expect((yield* global.pipe(Effect.provide(team.authorization), Effect.flip))._tag).toBe(
      "PermissionDenied",
    )
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)

it.effect("invalid role graphs and unavailable sources fail closed, distinct from denial", () =>
  Effect.gen(function* () {
    const offline = new Authorization.AuthorizationUnavailable()
    yield* initializeMembership
    const team = yield* membership(() => Effect.succeed(definitions))
    const { organizationId } = yield* team.create({ name: "A" })
    yield* team.changeRoles(organizationId, actor, ["support"])
    const check = (load: Parameters<typeof membership>[0]) =>
      Effect.gen(function* () {
        const api = yield* membership(load)
        return yield* Authorization.requirePermission(actor, view(organizationId)).pipe(
          Effect.provide(api.authorization),
          Effect.flip,
        )
      })
    expect(yield* check(() => Effect.fail(offline))).toBe(offline)
    const cycle = { id: "reader", actions: [], inherits: ["support"] }
    const invalid = yield* check(() =>
      Effect.succeed([cycle, { id: "support", actions: [], inherits: ["reader"] }]),
    )
    expect(invalid._tag).toBe("AuthorizationUnavailable")
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)
