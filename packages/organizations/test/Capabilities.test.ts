import { organizationPolicy } from "../../../registry/server/organizations/membership.ts"
import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Membership from "@effect-auth-ui/organizations/Membership"
import * as Invitations from "@effect-auth-ui/organizations/Invitations"
import * as RoleEditor from "@effect-auth-ui/organizations/RoleEditor"
import * as Search from "@effect-auth-ui/organizations/Search"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SubjectId } from "@yielded/auth/Schema"
import { SessionId } from "@yielded/auth/Sessions"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as SqlClient from "effect/sql/SqlClient"

const owner = SubjectId.make("owner")
const email = "guest@example.org"
const session = (subjectId: SubjectId) =>
  Effect.succeed({ subjectId, sessionId: SessionId.make("first") })
const failure = <A, E extends { readonly _tag: string }>(op: Effect.Effect<A, E>) =>
  op.pipe(
    Effect.flip,
    Effect.map((e) => ("reason" in e ? e.reason : e._tag)),
  )
const identity = {
  ...organizationPolicy,
  requireSession: session(owner),
  isActive: () => Effect.succeed(true),
}
const tables = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql`SELECT name FROM sqlite_master WHERE name IN ('eau_invitations', 'eau_role_policies') ORDER BY name`
})

it.effect("membership and authorized search need neither optional table nor email delivery", () =>
  Effect.gen(function* () {
    yield* Membership.initialize
    const team = yield* Membership.make(identity)
    const org = yield* team.create({ name: "Team" })
    yield* team.select(org.organizationId)
    expect(yield* team.current()).toEqual(org)
    expect(yield* team.listMine()).toEqual([org])
    yield* team.changeRoles(org.organizationId, owner, ["member"])
    expect(yield* failure(team.setOwner(org.organizationId, owner, false))).toBe("LastOwner")
    expect(yield* team.listMembers(org.organizationId)).toEqual([
      { subjectId: owner, isOwner: true, roles: ["member"] },
    ])
    const denied = yield* Search.make(identity)
    expect(yield* failure(denied.search("Team"))).toBe("PermissionDenied")
    const allowed = yield* Search.make({
      ...identity,
      globalAuthorization: Layer.succeed(Authorization.Service, {
        check: (_, p) =>
          Effect.succeed(p.scope._tag === "Global" && p.action === "organizations.search"),
      }),
    })
    expect(yield* allowed.search("Team")).toEqual([org])
    expect(yield* tables).toEqual([])
    yield* Invitations.initialize
    const invites = yield* Invitations.make({
      ...identity,
      verifiedEmail: () => Effect.succeed(email),
    })
    yield* invites.invite(org.organizationId, { email, roles: ["member"] })
    expect(yield* invites.listMyInvitations()).toHaveLength(1)
    expect(yield* tables).toEqual([{ name: "eau_invitations" }])
  }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)

it.effect(
  "editor works alone and rechecks pending invitations even after incremental installation",
  () =>
    Effect.gen(function* () {
      yield* Membership.initialize
      yield* RoleEditor.initialize
      const editor = yield* RoleEditor.make({ ...identity, roleEditor: { actions: ["read"] } })
      const options = { ...identity, loadRoles: editor.loadRoles }
      const team = yield* Membership.make(options)
      const { organizationId: id } = yield* team.create({ name: "Team" })
      const change = { kind: "create", role: { id: "reader", actions: [], inherits: [] } } as const
      const initial = yield* editor.roleCatalog(id)
      const preview = yield* editor.previewRole(id, change, initial.revision)
      yield* editor.applyRole(id, change, initial.revision, preview.confirmation)
      expect(yield* team.listRoles(id)).toContain("reader")
      expect(yield* tables).toEqual([{ name: "eau_role_policies" }])
      const update = { kind: "update", role: { ...change.role, actions: ["read"] } } as const
      const { revision } = yield* editor.roleCatalog(id)
      const before = yield* editor.previewRole(id, update, revision)
      yield* Invitations.initialize
      const invites = yield* Invitations.make({
        ...options,
        verifiedEmail: () => Effect.succeed(email),
      })
      yield* invites.invite(id, { email, roles: ["reader"] })
      expect(yield* failure(editor.applyRole(id, update, revision, before.confirmation))).toBe(
        "Conflict",
      )
      expect(yield* invites.listInvitations(id)).toHaveLength(1)
      const after = yield* editor.previewRole(id, update, revision)
      expect(after.invitations).toBe(1)
      yield* editor.applyRole(id, update, revision, after.confirmation)
      expect(yield* invites.listInvitations(id)).toEqual([])
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
)
