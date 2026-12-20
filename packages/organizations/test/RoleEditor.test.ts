import { organizationPolicy } from "../../../registry/server/organizations/membership.ts"
import { mkdtempDisposableSync } from "node:fs"
import { tmpdir } from "node:os"
import { join as joinPath } from "node:path"
import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Operations from "@effect-auth-ui/organizations/Operations"
import { postgres } from "../../core/test/database.ts"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SubjectId } from "@yielded/auth/Schema"
import { SessionId } from "@yielded/auth/Sessions"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as SqlClient from "effect/sql/SqlClient"
import * as TestClock from "effect/testing/TestClock"

const owner = SubjectId.make("owner")
const guest = SubjectId.make("guest")
const admin = SubjectId.make("admin")
const email = "guest@example.org"
const session = (subjectId: SubjectId) =>
  Effect.succeed({ subjectId, sessionId: SessionId.make("first") })
const failure = <A, E extends { readonly _tag: string }>(op: Effect.Effect<A, E>) =>
  op.pipe(
    Effect.flip,
    Effect.map((e) => ("reason" in e ? e.reason : e._tag)),
  )
const withDatabase = <E>(body: Effect.Effect<void, E, SqlClient.SqlClient>) =>
  Operations.initialize.pipe(
    Effect.andThen(Operations.initializeRoleEditor),
    Effect.andThen(body),
    Effect.provide(postgres() ?? SqliteClient.layer({ filename: ":memory:" })),
  )
const role = (
  id: string,
  actions: ReadonlyArray<string> = [],
  inherits: ReadonlyArray<string> = [],
) => ({ id, actions, inherits })
const create = (definition: ReturnType<typeof role>) =>
  ({ kind: "create", role: definition }) as const
const fixture = Effect.gen(function* () {
  const grants = new Set<string>()
  const inactive = new Set<SubjectId>()
  const connect = (subjectId: SubjectId, actions = ["read", "write"]) =>
    Operations.make({
      ...organizationPolicy,
      requireSession: session(subjectId),
      isActive: (id) => Effect.succeed(!inactive.has(id)),
      roleEditor: { actions },
      verifiedEmail: () => Effect.succeed(email),
      globalAuthorization: Layer.succeed(Authorization.Service, {
        check: (actor, p) =>
          Effect.succeed(actor === admin && p.scope._tag === "Global" && grants.has(p.action)),
      }),
    })
  const api = yield* connect(owner)
  const member = yield* connect(guest)
  const global = yield* connect(admin)
  const { organizationId: id } = yield* api.create({ name: "Team" })
  const add = (definition: ReturnType<typeof role>) =>
    Effect.gen(function* () {
      const { revision } = yield* api.roleCatalog(id)
      const change = create(definition)
      const preview = yield* api.previewRole(id, change, revision)
      yield* api.applyRole(id, change, revision, preview.confirmation)
    })
  const join = (roles: ReadonlyArray<string>) =>
    api
      .invite(id, { email, roles })
      .pipe(Effect.flatMap((i) => member.acceptInvitation(i.invitationId)))
  return { id, api, member, global, add, join, grants, inactive, connect }
})
it.effect(
  "only active owners and dedicated global managers can edit; no implicit membership or business access",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { id, api, member, global, join, grants, inactive } = yield* fixture
        expect(yield* failure(member.roleCatalog(id))).toBe("PermissionDenied")
        yield* join(["admin"])
        grants.add("organizations.members.manage")
        expect(yield* failure(global.roleCatalog(id))).toBe("PermissionDenied")
        expect(yield* failure(member.roleCatalog(id))).toBe("PermissionDenied")
        grants.clear()
        grants.add("organizations.roles.manage")
        const { revision } = yield* global.roleCatalog(id)
        const change = create(role("reader", ["read"]))
        const preview = yield* global.previewRole(id, change, revision)
        grants.clear()
        expect(yield* failure(global.applyRole(id, change, revision, preview.confirmation))).toBe(
          "PermissionDenied",
        )
        grants.add("organizations.roles.manage")
        yield* global.applyRole(id, change, revision, preview.confirmation)
        expect(yield* api.listRoles(id)).toStrictEqual(["admin", "member", "reader"])
        expect(yield* failure(global.select(id))).toBe("NotFound")
        expect(yield* failure(global.listMembers(id))).toBe("PermissionDenied")
        expect(
          yield* failure(
            Authorization.requirePermission(admin, {
              scope: { _tag: "Organization", organizationId: id },
              action: "read",
            }).pipe(Effect.provide(global.authorization)),
          ),
        ).toBe("PermissionDenied")
        inactive.add(owner)
        expect(yield* failure(api.roleCatalog(id))).toBe("InactiveSubject")
      }),
    ),
)
it.effect("presets are immutable; validate all ancestors, actions and stable IDs", () =>
  withDatabase(
    Effect.gen(function* () {
      const { api, id, add, connect } = yield* fixture
      yield* add(role("a"))
      yield* add(role("b", [], ["a"]))
      const before = yield* api.roleCatalog(id)
      for (const change of [
        create(role("owner")),
        create(role("admin")),
        create(role("a")),
        create(role("x", ["members.manage"])),
        create(role("x", [], ["admin"])),
        create(role("x", [], ["unknown"])),
        create(role("x", ["unknown"])),
        { kind: "update", role: role("a", [], ["b"]) },
        { kind: "update", role: role("renamed") },
        { kind: "update", role: role("member") },
        { kind: "delete", id: "admin" },
      ] as const)
        expect(yield* failure(api.previewRole(id, change, before.revision))).toBe("InvalidInput")
      expect(yield* api.roleCatalog(id)).toStrictEqual(before)
      const enabled = yield* connect(owner, ["members.manage"])
      const { revision } = yield* enabled.roleCatalog(id)
      const change = create(role("delegate", [], ["admin"]))
      const preview = yield* enabled.previewRole(id, change, revision)
      yield* enabled.applyRole(id, change, revision, preview.confirmation)
      expect((yield* enabled.roleCatalog(id)).roles.at(-1)?.effective).toStrictEqual([
        "members.manage",
      ])
      expect(yield* failure(api.listRoles(id))).toBe("AuthorizationUnavailable")
    }),
  ),
)
it.effect(
  "effective descendants, exact recipients and proposal are bound to atomic confirmation",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { api, id, member, add, join } = yield* fixture
        yield* add(role("base", ["read"]))
        yield* add(role("child", [], ["base"]))
        yield* add(role("leaf", [], ["child"]))
        yield* add(role("stable", ["read", "write"], ["leaf"]))
        yield* join(["leaf", "child"])
        const canRead = Authorization.requirePermission(guest, {
          scope: { _tag: "Organization", organizationId: id },
          action: "read",
        }).pipe(Effect.provide(member.authorization))
        yield* canRead
        const keep = yield* api.invite(id, { email: "keep@example.org", roles: ["stable"] })
        const first = yield* api.invite(id, { email: "first@example.org", roles: ["leaf"] })
        const { revision } = yield* api.roleCatalog(id)
        const change = { kind: "update", role: role("base", ["write"]) } as const
        const preview = api.previewRole(id, change, revision)
        const impact = yield* preview
        expect(impact).toStrictEqual({
          members: 1,
          invitations: 1,
          roles: ["base", "child", "leaf"],
          confirmation: impact.confirmation,
        })
        const apply = api.applyRole(id, change, revision, impact.confirmation)
        expect(
          yield* failure(
            api.applyRole(
              id,
              { kind: "update", role: role("base") },
              revision,
              impact.confirmation,
            ),
          ),
        ).toBe("Conflict")
        yield* api.revokeInvitation(id, first.invitationId)
        const second = yield* api.invite(id, { email: "second@example.org", roles: ["base"] })
        expect(yield* failure(apply)).toBe("Conflict")
        const refreshed = yield* preview
        yield* api.changeRoles(id, guest, [])
        yield* api.changeRoles(id, owner, ["leaf"])
        expect(yield* failure(api.applyRole(id, change, revision, refreshed.confirmation))).toBe(
          "Conflict",
        )
        expect(yield* api.listInvitations(id)).toStrictEqual(
          [keep, second].sort((a, b) => (a.invitationId < b.invitationId ? -1 : 1)),
        )
        yield* api.changeRoles(id, owner, [])
        yield* api.changeRoles(id, guest, ["leaf", "child"])
        yield* canRead
        yield* api.applyRole(id, change, revision, (yield* preview).confirmation)
        expect(yield* failure(canRead)).toBe("PermissionDenied")
        expect(yield* api.listInvitations(id)).toStrictEqual([keep])
        expect(yield* api.invitationHistory(id)).toContainEqual({ ...second, status: "revoked" })
        expect(
          Option.getOrThrow(
            Array.findFirst(yield* api.listMembers(id), (m) => m.subjectId === guest),
          ).roles,
        ).toStrictEqual(["child", "leaf"])
        expect(yield* failure(preview)).toBe("Conflict")
      }),
    ),
)
it.effect("deletion requires no inheritors, members or live invitations; catalogs are scoped", () =>
  withDatabase(
    Effect.gen(function* () {
      const { api, id, add, join } = yield* fixture
      yield* add(role("base"))
      yield* add(role("child", [], ["base"]))
      const other = yield* api.create({ name: "Other" })
      expect(yield* api.listRoles(other.organizationId)).toStrictEqual(["admin", "member"])
      const { revision } = yield* api.roleCatalog(id)
      expect(yield* failure(api.previewRole(id, { kind: "delete", id: "base" }, revision))).toBe(
        "Conflict",
      )
      const change = { kind: "delete", id: "child" } as const
      const preview = api.previewRole(id, change, revision)
      const old = yield* preview
      yield* join(["child"])
      expect(yield* failure(api.applyRole(id, change, revision, old.confirmation))).toBe("Conflict")
      yield* api.changeRoles(id, guest, [])
      yield* api.invite(id, { email: "pending@example.org", roles: ["child"] })
      expect(yield* failure(preview)).toBe("Conflict")
      yield* TestClock.adjust("7 days")
      yield* api.applyRole(id, change, revision, (yield* preview).confirmation)
      expect(yield* api.listRoles(id)).toStrictEqual(["admin", "member", "base"])
    }),
  ),
)

it.effect("editor is opt-in and cannot share an external loader", () =>
  withDatabase(
    Effect.gen(function* () {
      const base = {
        ...organizationPolicy,
        requireSession: session(owner),
        isActive: () => Effect.succeed(true),
      }
      const plain = yield* Operations.make(base)
      const { organizationId: id } = yield* plain.create({ name: "Defaults" })
      expect(yield* plain.listRoles(id)).toStrictEqual(["admin", "member"])
      expect(yield* failure(plain.roleCatalog(id))).toBe("InvalidOptions")
      const loadRoles = () => Effect.succeed([{ id: "custom", actions: [], inherits: [] }])
      const external = yield* Operations.make({ ...base, loadRoles })
      expect(yield* external.listRoles(id)).toStrictEqual(["custom"])
      const rejected = yield* Effect.flip(
        Operations.make({ ...base, loadRoles, roleEditor: { actions: [] } }),
      )
      expect(rejected.reason).toBe("InvalidOptions")
    }),
  ),
)

it.effect(
  "forward parents survive restart; competing previews on two connections cannot overwrite a winner",
  () =>
    Effect.gen(function* () {
      const scratch = yield* Effect.acquireRelease(
        Effect.sync(() => mkdtempDisposableSync(joinPath(tmpdir(), "eau-role-editor-"))),
        (dir) => Effect.sync(() => dir.remove()),
      )
      const filename = joinPath(scratch.path, "roles.sqlite")
      const database = postgres() ?? SqliteClient.layer({ filename })
      const setup = Operations.initialize.pipe(Effect.andThen(Operations.initializeRoleEditor))
      const reopen = Operations.make({
        ...organizationPolicy,
        requireSession: session(owner),
        isActive: () => Effect.succeed(true),
        roleEditor: { actions: ["read", "write"] },
      })
      const { id, expected } = yield* Effect.gen(function* () {
        yield* setup
        const { api, id, add } = yield* fixture
        yield* add(role("child", ["write"]))
        yield* add(role("parent", ["read"]))
        const { revision } = yield* api.roleCatalog(id)
        const update = { kind: "update", role: role("child", ["write"], ["parent"]) } as const
        const preview = yield* api.previewRole(id, update, revision)
        yield* Effect.gen(function* () {
          const second = yield* reopen
          const other = { kind: "update", role: role("parent") } as const
          const competing = yield* second.previewRole(id, other, revision)
          yield* api.applyRole(id, update, revision, preview.confirmation)
          expect(
            yield* failure(second.applyRole(id, other, revision, competing.confirmation)),
          ).toBe("Conflict")
        }).pipe(Effect.provide(database))
        const expected = yield* api.roleCatalog(id)
        expect(expected.roles.slice(2)).toStrictEqual([
          { ...update.role, editable: true, effective: ["read", "write"] },
          { ...role("parent", ["read"]), editable: true, effective: ["read"] },
        ])
        return { id, expected }
      }).pipe(Effect.provide(database))
      const persisted = yield* setup.pipe(
        Effect.andThen(reopen),
        Effect.flatMap((api) => api.roleCatalog(id)),
        Effect.provide(database),
      )
      expect(persisted).toStrictEqual(expected)
    }),
)
