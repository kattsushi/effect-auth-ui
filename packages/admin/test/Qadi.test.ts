import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import { initializePrivileges, makePrivileges } from "../../../registry/server/admin/privileges.ts"
import { postgres } from "../../core/test/database.ts"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as SqlClient from "effect/sql/SqlClient"

const alice = SubjectId.make("alice")
const bob = SubjectId.make("bob")
const inactive = SubjectId.make("inactive")
const connect = (subjectId: SubjectId) =>
  makePrivileges(Effect.succeed({ subjectId }), (id) => Effect.succeed(id !== inactive))
const seed = Effect.gen(function* () {
  yield* initializePrivileges
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT INTO eau_global_admins (subject_id) VALUES (${alice})`
})
const database = () => postgres() ?? SqliteClient.layer({ filename: ":memory:" })

it.effect("cannot bootstrap through grant or bypass a missing guard", () =>
  Effect.gen(function* () {
    yield* initializePrivileges
    const api = yield* connect(alice)
    expect((yield* Effect.flip(api.grant(alice)))._tag).toBe("PermissionDenied")
    const sql = yield* SqlClient.SqlClient
    yield* sql`DELETE FROM eau_admin_guard`
    expect((yield* Effect.flip(api.grant(bob)))._tag).toBe("AuthorizationUnavailable")
  }).pipe(Effect.provide(database())),
)

it.effect(
  "checks current assignments on every execution, without organization or arbitrary grants",
  () =>
    Effect.gen(function* () {
      yield* seed
      const owner = yield* connect(alice)
      const member = yield* connect(bob)
      const read = Authorization.requirePermission(bob, {
        scope: { _tag: "Global" },
        action: "users.read",
      })
      const check = Effect.gen(function* () {
        expect((yield* Effect.flip(read))._tag).toBe("PermissionDenied")
        expect((yield* Effect.flip(member.revoke(alice)))._tag).toBe("PermissionDenied")
        expect((yield* Effect.flip(owner.grant(inactive)))._tag).toBe("InactiveSubject")
        yield* owner.grant(bob)
        yield* owner.grant(bob)
        yield* read
        expect(yield* member.isGranted(bob)).toBe(true)
        for (const permission of [
          { scope: { _tag: "Global" }, action: "organizations.roles.manage" },
          { scope: { _tag: "Global" }, action: "billing.edit" },
          { scope: { _tag: "Organization", organizationId: "A" }, action: "users.read" },
        ] as const) {
          expect((yield* Effect.flip(Authorization.requirePermission(bob, permission)))._tag).toBe(
            "PermissionDenied",
          )
        }
        yield* owner.revoke(bob)
        expect(yield* owner.isGranted(bob)).toBe(false)
        expect((yield* Effect.flip(read))._tag).toBe("PermissionDenied")
        expect((yield* Effect.flip(member.grant(bob)))._tag).toBe("PermissionDenied")
      })
      yield* check.pipe(Effect.provide(member.authorization))
    }).pipe(Effect.provide(database())),
)

it.effect("serializes self-revocations and refuses to leave only an inactive assignment", () =>
  Effect.gen(function* () {
    yield* seed
    const a = yield* connect(alice)
    const b = yield* connect(bob)
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO eau_global_admins (subject_id) VALUES (${inactive})`
    expect((yield* Effect.flip(a.revoke(alice)))._tag).toBe("LastAdministrator")
    yield* a.grant(bob)
    const attempt = (effect: ReturnType<typeof a.revoke>) =>
      effect.pipe(
        Effect.as("removed"),
        Effect.catchTag("LastAdministrator", () => Effect.succeed("protected")),
      )
    const outcomes = yield* Effect.all([attempt(a.revoke(alice)), attempt(b.revoke(bob))], {
      concurrency: "unbounded",
    })
    expect(outcomes.toSorted()).toStrictEqual(["protected", "removed"])
    const survivor = outcomes[0] === "removed" ? b : a
    expect(yield* survivor.isGranted(alice)).not.toBe(yield* survivor.isGranted(bob))
  }).pipe(Effect.provide(database())),
)

it.effect("grants and revocations survive reopening the database", () =>
  Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtempDisposable(join(tmpdir(), "admin-roles-"))),
      (directory) => Effect.promise(() => directory.remove()),
    )
    const filename = join(dir.path, "test.db")
    const persistent = postgres() ?? SqliteClient.layer({ filename })
    const run = <E>(effect: Effect.Effect<void, E, SqlClient.SqlClient>) =>
      effect.pipe(Effect.provide(persistent))
    yield* run(
      Effect.gen(function* () {
        yield* seed
        yield* (yield* connect(alice)).grant(bob)
      }),
    )
    yield* run(
      Effect.gen(function* () {
        yield* initializePrivileges
        yield* (yield* connect(bob)).revoke(alice)
      }),
    )
    yield* run(
      Effect.gen(function* () {
        expect(yield* (yield* connect(bob)).isGranted(alice)).toBe(false)
      }),
    )
  }),
)
