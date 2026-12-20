import { organizationPolicy } from "../../../registry/server/organizations/membership.ts"
import { expect, it } from "@effect/vitest"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import type * as Organizations from "@effect-auth-ui/organizations"
import * as Operations from "@effect-auth-ui/organizations/Operations"
import { postgres } from "../../core/test/database.ts"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { SubjectId } from "@yielded/auth/Schema"
import { SessionId } from "@yielded/auth/Sessions"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as SqlClient from "effect/sql/SqlClient"

const alice = SubjectId.make("alice")
const bob = SubjectId.make("bob")
const carol = SubjectId.make("carol")
const inactive = SubjectId.make("inactive")
const connect = (
  subjectId: SubjectId,
  options: Organizations.Options = {},
  device = "first",
  loadRoles?: (
    id: string,
  ) => Effect.Effect<
    ReadonlyArray<Organizations.RoleDefinition>,
    Authorization.AuthorizationUnavailable
  >,
  globalAuthorization?: Layer.Layer<Authorization.Service>,
) =>
  Operations.make({
    ...organizationPolicy,
    requireSession: Effect.succeed({ subjectId, sessionId: SessionId.make(device) }),
    isActive: (id) => Effect.succeed(id !== inactive),
    options,
    ...(globalAuthorization ? { globalAuthorization } : {}),
    ...(loadRoles ? { loadRoles } : {}),
  })
const reason = (failure: Organizations.Error | { readonly _tag: "AuthorizationUnavailable" }) =>
  failure._tag === "OrganizationError" ? failure.reason : failure._tag
const withDatabase = <E>(body: Effect.Effect<void, E, SqlClient.SqlClient>) =>
  Operations.initialize.pipe(
    Effect.andThen(body),
    Effect.provide(postgres() ?? SqliteClient.layer({ filename: ":memory:" })),
  )
const seed = (organizationId: string, id: SubjectId, isOwner = false) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO eau_memberships (organization_id, subject_id, is_owner) VALUES (${organizationId}, ${id}, ${isOwner ? 1 : 0})`
  })

it.effect("standalone initialization and management do not require global grants", () =>
  withDatabase(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const owner = yield* connect(alice)
      const { organizationId } = yield* owner.create({ name: "A" })
      const outsider = yield* connect(carol)
      expect((yield* Effect.flip(outsider.listMembers(organizationId)))._tag).toBe(
        "PermissionDenied",
      )
      expect(
        yield* sql.onDialectOrElse({
          pg: () => sql`SELECT 1 WHERE to_regclass('eau_global_admins') IS NOT NULL`,
          orElse: () => sql`SELECT name FROM sqlite_master WHERE name = 'eau_global_admins'`,
        }),
      ).toStrictEqual([])
    }),
  ),
)

const management = (allowed: () => boolean) =>
  Layer.succeed(Authorization.Service, {
    check: (id, permission) =>
      Effect.sync(() => {
        expect(id).toBe(carol)
        expect(permission).toStrictEqual({
          scope: { _tag: "Global" },
          action: "organizations.members.manage",
        })
        return allowed()
      }),
  })

it.effect("creation requires an active account and policy approval; quotas serialize", () =>
  withDatabase(
    Effect.gen(function* () {
      const disabled = yield* connect(alice, { allowCreation: false })
      const dead = yield* connect(inactive)
      const input = { name: "Shared" }
      expect(reason(yield* Effect.flip(disabled.create(input)))).toBe("CreationDisabled")
      expect(reason(yield* Effect.flip(dead.create(input)))).toBe("InactiveSubject")
      const api = yield* connect(alice, {
        allowCreation: (id) => Effect.succeed(id === alice),
        organizationLimit: 1,
        membershipLimit: 1,
      })
      const create = api.create(input).pipe(
        Effect.as("created"),
        Effect.catch((e) => Effect.succeed(reason(e))),
      )
      const results = yield* Effect.all([create, create], { concurrency: "unbounded" })
      expect(Array.sort(results, Order.String)).toStrictEqual(["OrganizationLimit", "created"])
      const mine = yield* api.listMine()
      expect(mine.length).toBe(1)
      expect(yield* api.listMembers(mine[0]!.organizationId)).toStrictEqual([
        { subjectId: alice, isOwner: true, roles: [] },
      ])
      yield* (yield* connect(bob, { organizationLimit: 1 })).create(input)
    }),
  ),
)

it.effect("a full membership allocation rolls back creation, including quota and slug", () =>
  withDatabase(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      // Simulate an existing allocation before the private insertion path runs.
      yield* sql.onDialectOrElse({
        pg: () =>
          Effect.gen(function* () {
            yield* sql`CREATE FUNCTION seed_member() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN
                INSERT INTO eau_memberships (organization_id, subject_id, is_owner)
                VALUES (NEW.id, 'bob', 0);
                RETURN NEW;
              END; $$`
            yield* sql`CREATE TRIGGER seed_member AFTER INSERT ON eau_organizations
              FOR EACH ROW EXECUTE FUNCTION seed_member()`
          }),
        orElse: () => sql`CREATE TRIGGER seed_member AFTER INSERT ON eau_organizations
          BEGIN INSERT INTO eau_memberships (organization_id, subject_id, is_owner)
          VALUES (NEW.id, 'bob', 0); END`,
      })
      const options = { organizationLimit: 1, allowSlug: true }
      const input = { name: "Team", slug: "team" }
      const full = yield* connect(alice, { ...options, membershipLimit: 1 })
      expect(reason(yield* Effect.flip(full.create(input)))).toBe("MembershipLimit")
      expect(yield* full.listMine()).toStrictEqual([])
      const fits = yield* connect(alice, { ...options, membershipLimit: 2 })
      const team = yield* fits.create(input)
      expect((yield* fits.listMembers(team.organizationId)).length).toBe(2)
    }),
  ),
)

it.effect("duplicate names, unique aliases, per-session selection and personal context", () =>
  withDatabase(
    Effect.gen(function* () {
      const first = yield* connect(alice, { allowSlug: true, keepCurrentActiveOrganization: false })
      const second = yield* connect(alice, {}, "second")
      const other = yield* connect(bob, { allowSlug: true })
      const a = yield* first.create({ name: "Team", slug: "team" })
      expect(reason(yield* Effect.flip(other.create({ name: "Team", slug: "team" })))).toBe(
        "SlugTaken",
      )
      expect(yield* other.listMine()).toStrictEqual([])
      expect(yield* second.current()).toBe(null)
      expect(yield* other.current()).toBe(null)
      yield* second.select(a.organizationId)
      const b = yield* first.create({ name: "Team" })
      expect(a.organizationId).not.toBe(b.organizationId)
      expect(yield* first.current()).toStrictEqual(b)
      expect(yield* second.current()).toStrictEqual(a)
      const keep = yield* connect(alice, { keepCurrentActiveOrganization: true })
      yield* keep.create({ name: "Team" })
      expect(yield* first.current()).toStrictEqual(b)
      yield* first.select(null)
      expect(yield* first.current()).toBe(null)
      expect(yield* second.current()).toStrictEqual(a)
    }),
  ),
)

it.effect("delegation is scoped; owners and ownership grants remain protected", () =>
  withDatabase(
    Effect.gen(function* () {
      const owner = yield* connect(alice)
      const { organizationId: a } = yield* owner.create({ name: "A" })
      const { organizationId: b } = yield* owner.create({ name: "B" })
      yield* seed(a, bob)
      yield* seed(a, carol)
      yield* seed(b, bob)
      yield* owner.changeRoles(a, bob, ["admin"])
      const restricted = yield* connect(bob, { allowLocalAdminManagement: false })
      const local = yield* connect(bob, { allowLocalAdminManagement: true })
      expect((yield* Effect.flip(restricted.removeMember(a, carol)))._tag).toBe("PermissionDenied")
      expect((yield* Effect.flip(local.listMembers(b)))._tag).toBe("PermissionDenied")
      expect((yield* Effect.flip(local.changeRoles(a, alice, ["member"])))._tag).toBe(
        "PermissionDenied",
      )
      expect((yield* Effect.flip(local.removeMember(a, alice)))._tag).toBe("PermissionDenied")
      expect((yield* Effect.flip(local.setOwner(a, carol, true)))._tag).toBe("PermissionDenied")
      yield* local.changeRoles(a, carol, ["admin"])
      expect(yield* owner.listMembers(a)).toStrictEqual([
        { subjectId: alice, isOwner: true, roles: [] },
        { subjectId: bob, isOwner: false, roles: ["admin"] },
        { subjectId: carol, isOwner: false, roles: ["admin"] },
      ])
      yield* owner.changeRoles(a, bob, ["member"])
      expect((yield* Effect.flip(local.removeMember(a, carol)))._tag).toBe("PermissionDenied")
    }),
  ),
)

it.effect(
  "global management grants neither selection nor membership; removal clears every session",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        let granted = true
        const owner = yield* connect(alice)
        const { organizationId: id } = yield* owner.create({ name: "A" })
        yield* seed(id, bob)
        const global = yield* connect(
          carol,
          {},
          "first",
          undefined,
          management(() => granted),
        )
        const one = yield* connect(bob)
        const two = yield* connect(bob, {}, "second")
        yield* one.select(id)
        yield* two.select(id)
        yield* global.changeRoles(id, bob, ["admin"])
        expect((yield* global.listMembers(id)).length).toBe(2)
        expect(yield* global.listMine()).toStrictEqual([])
        yield* Effect.flip(global.select(id))
        expect(yield* global.current()).toBe(null)
        yield* global.removeMember(id, bob)
        expect(yield* one.current()).toBe(null)
        yield* seed(id, bob)
        expect((yield* owner.listMembers(id))[1]?.roles).toStrictEqual([])
        expect(yield* two.current()).toBe(null)
        yield* one.select(id)
        yield* sql`DELETE FROM eau_memberships WHERE organization_id = ${id} AND subject_id = ${bob}`
        expect(yield* one.current()).toBe(null)
        granted = false
        expect((yield* Effect.flip(global.listMembers(id)))._tag).toBe("PermissionDenied")
      }),
    ),
)

it.effect("competing withdrawals cannot leave only an inactive owner", () =>
  withDatabase(
    Effect.gen(function* () {
      const api = yield* connect(alice)
      const { organizationId: id } = yield* api.create({ name: "Team" })
      yield* seed(id, inactive, true)
      yield* seed(id, bob)
      const other = yield* connect(bob)
      const attempt = (op: ReturnType<typeof api.removeMember>) =>
        op.pipe(
          Effect.as("changed"),
          Effect.catchTag("OrganizationError", (e) => Effect.succeed(e.reason)),
        )
      expect(yield* attempt(api.removeMember(id, alice))).toBe("LastOwner")
      yield* api.setOwner(id, bob, true)
      const results = yield* Effect.all(
        [attempt(api.removeMember(id, alice)), attempt(other.setOwner(id, bob, false))],
        { concurrency: "unbounded" },
      )
      expect(Array.sort(results, Order.String)).toStrictEqual(["LastOwner", "changed"])
    }),
  ),
)

it.effect(
  "combines fresh tenant roles without granting business access by ownership or global status",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const setup = yield* connect(alice)
        const { organizationId: a } = yield* setup.create({ name: "A" })
        const { organizationId: b } = yield* setup.create({ name: "B" })
        let billing = true
        const load = (id: string) =>
          Effect.succeed(
            id === a
              ? [
                  {
                    id: "editor",
                    inherits: [],
                    actions: ["documents.edit"],
                  },
                  {
                    id: "billing",
                    inherits: [],
                    actions: billing ? ["billing.read"] : [],
                  },
                  {
                    id: "manager",
                    inherits: [],
                    actions: ["members.manage", "owners.manage"],
                  },
                ]
              : [{ id: "reader", actions: [], inherits: [] }],
          )
        const owner = yield* connect(alice, {}, "first", load)
        const user = yield* connect(bob, {}, "first", load)
        const global = yield* connect(
          carol,
          {},
          "first",
          load,
          management(() => true),
        )
        const check = (
          api: typeof user,
          subject: SubjectId,
          organizationId: string,
          action: string,
        ) =>
          Authorization.requirePermission(subject, {
            scope: { _tag: "Organization", organizationId },
            action,
          }).pipe(Effect.provide(api.authorization))
        yield* seed(a, bob)
        yield* seed(b, bob)
        yield* seed(a, SubjectId.make("dave"))
        expect(yield* owner.listRoles(a)).toStrictEqual(["editor", "billing", "manager"])
        expect(yield* global.listRoles(b)).toStrictEqual(["reader"])
        expect((yield* Effect.flip(user.listRoles(a)))._tag).toBe("PermissionDenied")
        yield* owner.changeRoles(a, bob, ["editor", "billing"])
        const edit = check(user, bob, a, "documents.edit")
        const read = check(user, bob, a, "billing.read")
        yield* edit
        yield* read
        for (const roles of [["owner"], ["OWNER"], ["reader"], ["editor", "editor"], ["missing"]]) {
          const failure = yield* Effect.flip(owner.changeRoles(a, bob, roles))
          expect(failure._tag === "OrganizationError" && failure.reason).toBe("InvalidInput")
        }
        yield* read
        yield* edit
        expect((yield* Effect.flip(check(user, bob, b, "documents.edit")))._tag).toBe(
          "PermissionDenied",
        )
        expect((yield* Effect.flip(check(owner, alice, a, "documents.edit")))._tag).toBe(
          "PermissionDenied",
        )
        expect((yield* Effect.flip(check(global, carol, a, "billing.read")))._tag).toBe(
          "PermissionDenied",
        )
        billing = false
        expect((yield* Effect.flip(read))._tag).toBe("PermissionDenied")
        yield* global.setOwner(a, bob, true)
        yield* edit
        yield* global.setOwner(a, bob, false)
        yield* owner.changeRoles(a, bob, ["manager"])
        expect((yield* Effect.flip(edit))._tag).toBe("PermissionDenied")
        expect(yield* user.listRoles(a)).toStrictEqual(["manager"])
        expect((yield* Effect.flip(user.changeRoles(a, bob, ["manager", "editor"])))._tag).toBe(
          "PermissionDenied",
        )
        expect(
          (yield* Effect.flip(user.changeRoles(a, SubjectId.make("dave"), ["editor"])))._tag,
        ).toBe("PermissionDenied")
        expect((yield* Effect.flip(user.setOwner(a, bob, true)))._tag).toBe("PermissionDenied")
        expect((yield* Effect.flip(user.removeMember(a, alice)))._tag).toBe("PermissionDenied")
        yield* owner.changeRoles(a, bob, [])
        expect((yield* Effect.flip(user.listMembers(a)))._tag).toBe("PermissionDenied")
      }),
    ),
)

it.effect("invalid definitions and withdrawn role IDs fail closed", () =>
  withDatabase(
    Effect.gen(function* () {
      const owner = yield* connect(alice)
      const { organizationId: id } = yield* owner.create({ name: "A" })
      yield* seed(id, bob)
      yield* owner.changeRoles(id, bob, ["admin"])
      for (const names of [["owner"], ["admin", "admin"], ["reader"]]) {
        const api = yield* connect(bob, {}, "first", () =>
          Effect.succeed(
            Array.map(names, (name) => ({
              id: name,
              inherits: [],
              actions: ["members.manage"],
            })),
          ),
        )
        expect((yield* Effect.flip(api.listMembers(id)))._tag).toBe("AuthorizationUnavailable")
      }
    }),
  ),
)
