import { organizationPolicy } from "../../../registry/server/organizations/membership.ts"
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
import * as Order from "effect/Order"
import * as SqlClient from "effect/sql/SqlClient"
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
    Effect.andThen(body),
    Effect.provide(postgres() ?? SqliteClient.layer({ filename: ":memory:" })),
  )
const fixture = Effect.gen(function* () {
  const inactive = new Set<SubjectId>()
  const addresses = new Map<SubjectId, string>([
    [guest, email],
    [admin, "admin@example.org"],
  ])
  const globals = new Set<SubjectId>()
  const connect = (subjectId: SubjectId, membershipLimit = 10) =>
    Operations.make({
      ...organizationPolicy,
      requireSession: session(subjectId),
      isActive: (id) => Effect.succeed(!inactive.has(id)),
      verifiedEmail: (id) => Effect.succeed(addresses.get(id) ?? null),
      options: { membershipLimit },
      globalAuthorization: Layer.succeed(Authorization.Service, {
        check: (id, permission) =>
          Effect.succeed(permission.action === "organizations.members.manage" && globals.has(id)),
      }),
    })
  const ownerApi = yield* connect(owner)
  const guestApi = yield* connect(guest)
  const managerApi = yield* connect(admin)
  const { organizationId: id } = yield* ownerApi.create({ name: "Team" })
  return { id, ownerApi, guestApi, managerApi, addresses, inactive, globals, connect }
})

it.effect(
  "canonical pending invitations require the live recipient, preserve selection and grant roles once",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { ownerApi, guestApi, managerApi, id, addresses, inactive } = yield* fixture
        const other = yield* guestApi.create({ name: "Personal" })
        yield* guestApi.select(other.organizationId)
        const roles = ["admin", "member"]
        const invitation = yield* ownerApi.invite(id, { email: " Guest@Example.org ", roles })
        const { invitationId: key } = invitation
        expect(invitation).toStrictEqual({
          invitationId: key,
          organizationId: id,
          organizationName: "Team",
          email,
          roles,
          expiresAt: 604800000,
        })
        expect(yield* failure(ownerApi.invite(id, { email, roles: [] }))).toBe("InvitationPending")
        expect(yield* ownerApi.listInvitations(id)).toStrictEqual([invitation])
        expect(yield* managerApi.listMyInvitations()).toStrictEqual([])
        expect(yield* failure(managerApi.acceptInvitation(key))).toBe("NotFound")
        expect(yield* guestApi.listMyInvitations()).toStrictEqual([invitation])
        addresses.delete(guest)
        expect(yield* guestApi.listMyInvitations()).toStrictEqual([])
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("NotFound")
        addresses.set(guest, "other@example.org")
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("NotFound")
        addresses.set(guest, email)
        inactive.add(guest)
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("InactiveSubject")
        inactive.clear()
        expect(yield* guestApi.listMine()).toStrictEqual([other])
        const accept = guestApi.acceptInvitation(key).pipe(
          Effect.as("accepted"),
          Effect.catch((e) => Effect.succeed(e._tag === "OrganizationError" ? e.reason : e._tag)),
        )
        expect(
          Array.sort(
            yield* Effect.all([accept, accept], { concurrency: "unbounded" }),
            Order.String,
          ),
        ).toStrictEqual(["NotFound", "accepted"])
        expect(yield* guestApi.current()).toStrictEqual(other)
        expect(yield* guestApi.listMyInvitations()).toStrictEqual([])
        const again = yield* ownerApi.invite(id, { email, roles: [] })
        expect(yield* failure(guestApi.acceptInvitation(again.invitationId))).toBe("AlreadyMember")
        expect(yield* ownerApi.listMembers(id)).toStrictEqual([
          { subjectId: guest, isOwner: false, roles },
          { subjectId: owner, isOwner: true, roles: [] },
        ])
      }),
    ),
)

it.effect("only managers can issue, inspect and revoke; expiry and revocation invalidate IDs", () =>
  withDatabase(
    Effect.gen(function* () {
      const { id, ownerApi, guestApi } = yield* fixture
      for (const roles of [["OWNER"], ["missing"], ["member", "member"]])
        expect(yield* failure(ownerApi.invite(id, { email, roles }))).toBe("InvalidInput")
      expect(yield* failure(ownerApi.invite(id, { email: "bad", roles: [] }))).toBe("InvalidInput")
      expect(yield* ownerApi.listInvitations(id)).toStrictEqual([])
      const input = { email, roles: [] }
      expect(yield* failure(guestApi.invite(id, input))).toBe("PermissionDenied")
      expect(yield* failure(guestApi.listInvitations(id))).toBe("PermissionDenied")
      const { invitationId: key } = yield* ownerApi.invite(id, input)
      expect(yield* failure(guestApi.revokeInvitation(id, key))).toBe("PermissionDenied")
      const other = yield* ownerApi.create({ name: "Other" })
      expect(yield* failure(ownerApi.revokeInvitation(other.organizationId, key))).toBe("NotFound")
      yield* ownerApi.revokeInvitation(id, key)
      expect(yield* failure(guestApi.acceptInvitation(key))).toBe("NotFound")
      const expired = yield* ownerApi.invite(id, input)
      yield* TestClock.adjust("7 days")
      expect(yield* guestApi.listMyInvitations()).toStrictEqual([])
      expect(yield* ownerApi.listInvitations(id)).toStrictEqual([])
      expect(yield* failure(guestApi.acceptInvitation(expired.invitationId))).toBe("NotFound")
      yield* guestApi.acceptInvitation((yield* ownerApi.invite(id, input)).invitationId)
      expect(yield* guestApi.current()).toBe(null)
      expect((yield* ownerApi.listMembers(id))[0]).toStrictEqual({
        subjectId: guest,
        isOwner: false,
        roles: [],
      })
    }),
  ),
)

it.effect(
  "rechecks active inviter, global access, local management and directly assignable roles",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { ownerApi, guestApi, managerApi, id, globals, inactive } = yield* fixture
        globals.add(admin)
        const input = { email, roles: ["member"] }
        const first = yield* managerApi.invite(id, input)
        globals.clear()
        expect(yield* failure(guestApi.acceptInvitation(first.invitationId))).toBe(
          "PermissionDenied",
        )
        yield* ownerApi.revokeInvitation(id, first.invitationId)
        yield* managerApi.acceptInvitation(
          (yield* ownerApi.invite(id, { email: "admin@example.org", roles: ["admin"] }))
            .invitationId,
        )
        expect(yield* failure(managerApi.invite(id, input))).toBe("PermissionDenied")
        yield* ownerApi.changeRoles(id, admin, ["admin", "member"])
        const { invitationId: key } = yield* managerApi.invite(id, input)
        inactive.add(admin)
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("InactiveSubject")
        inactive.clear()
        yield* ownerApi.changeRoles(id, admin, ["admin"])
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("PermissionDenied")
        yield* ownerApi.changeRoles(id, admin, ["member"])
        expect(yield* failure(guestApi.acceptInvitation(key))).toBe("PermissionDenied")
        expect(yield* guestApi.listMine()).toStrictEqual([])
        expect(yield* managerApi.listMine()).toStrictEqual([{ organizationId: id, name: "Team" }])
      }),
    ),
)

it.effect(
  "missing lookup, directory failure, retired roles, capacity and late SQL failure never consume or enroll",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { ownerApi, guestApi, id, connect } = yield* fixture
        const input = { email, roles: ["member"] }
        const invitation = yield* ownerApi.invite(id, input)
        const config = {
          ...organizationPolicy,
          requireSession: session(guest),
          isActive: () => Effect.succeed(true),
        }
        for (const api of [
          yield* Operations.make(config),
          yield* Operations.make({ ...config, verifiedEmail: () => Effect.fail("offline") }),
        ]) {
          expect(yield* failure(api.listMyInvitations())).toBe("Unavailable")
          expect(yield* failure(api.acceptInvitation(invitation.invitationId))).toBe("Unavailable")
        }
        const retired = yield* Operations.make({
          ...config,
          verifiedEmail: () => Effect.succeed(email),
          loadRoles: () => Effect.succeed([]),
        })
        expect(yield* failure(retired.acceptInvitation(invitation.invitationId))).toBe(
          "InvalidInput",
        )
        const full = yield* connect(guest, 1)
        expect(yield* failure(full.acceptInvitation(invitation.invitationId))).toBe(
          "MembershipLimit",
        )
        const sql = yield* SqlClient.SqlClient
        yield* sql.onDialectOrElse({
          pg: () =>
            sql`ALTER TABLE eau_membership_roles ADD CONSTRAINT reject_assignment CHECK (false) NOT VALID`,
          orElse: () =>
            sql`CREATE TRIGGER reject_assignment BEFORE INSERT ON eau_membership_roles BEGIN SELECT RAISE(ABORT,'rejected'); END`,
        })
        expect(yield* failure(guestApi.acceptInvitation(invitation.invitationId))).toBe(
          "Unavailable",
        )
        expect(yield* guestApi.listMine()).toStrictEqual([])
        expect(yield* guestApi.listMyInvitations()).toStrictEqual([invitation])
      }),
    ),
)

it.effect(
  "history is manager-only and includes terminal decisions without changing pending lists",
  () =>
    withDatabase(
      Effect.gen(function* () {
        const { id, ownerApi, guestApi } = yield* fixture
        const first = yield* ownerApi.invite(id, { email, roles: ["member"] })
        expect(yield* failure(guestApi.invitationHistory(id))).toBe("PermissionDenied")
        expect(yield* ownerApi.invitationHistory(id)).toEqual([{ ...first, status: "pending" }])
        yield* ownerApi.revokeInvitation(id, first.invitationId)
        const stale = yield* ownerApi.invite(id, { email, roles: [] })
        yield* TestClock.adjust("7 days")
        expect(yield* ownerApi.invitationHistory(id)).toContainEqual({
          ...stale,
          status: "expired",
        })
        const live = yield* ownerApi.invite(id, { email, roles: [] })
        yield* guestApi.acceptInvitation(live.invitationId)
        expect(yield* ownerApi.listInvitations(id)).toEqual([])
        const history = yield* ownerApi.invitationHistory(id)
        expect(history).toHaveLength(3)
        expect(history).toContainEqual({ ...first, status: "revoked" })
        expect(history).toContainEqual({ ...stale, status: "expired" })
        expect(history).toContainEqual({ ...live, status: "accepted" })
      }),
    ),
)

it.effect("reject claims a live verified recipient only, without granting membership", () =>
  withDatabase(
    Effect.gen(function* () {
      const { id, ownerApi, guestApi, managerApi, addresses } = yield* fixture
      const row = yield* ownerApi.invite(id, { email, roles: [] })
      const key = row.invitationId
      expect(yield* failure(managerApi.rejectInvitation(key))).toBe("NotFound")
      addresses.delete(guest)
      expect(yield* failure(guestApi.rejectInvitation(key))).toBe("NotFound")
      expect(yield* ownerApi.listInvitations(id)).toEqual([row])
      addresses.set(guest, email)
      yield* guestApi.rejectInvitation(key)
      expect(yield* failure(guestApi.acceptInvitation(key))).toBe("NotFound")
      expect(yield* failure(guestApi.rejectInvitation(key))).toBe("NotFound")
      expect(yield* guestApi.listMine()).toEqual([])
      expect(yield* guestApi.listMyInvitations()).toEqual([])
      expect(yield* ownerApi.invitationHistory(id)).toEqual([{ ...row, status: "rejected" }])
    }),
  ),
)

it.effect("resend requires current management rights and reuses the same unexpired grant", () =>
  withDatabase(
    Effect.gen(function* () {
      const { id, ownerApi, guestApi } = yield* fixture
      const row = yield* ownerApi.invite(id, { email, roles: ["member"] })
      const key = row.invitationId
      expect(yield* failure(guestApi.resendInvitation(id, key))).toBe("PermissionDenied")
      yield* TestClock.adjust("1 day")
      expect(yield* ownerApi.resendInvitation(id, key)).toEqual(row)
      expect(yield* guestApi.listMyInvitations()).toEqual([row])
      yield* TestClock.adjust("6 days")
      expect(yield* failure(ownerApi.resendInvitation(id, key))).toBe("NotFound")
      expect(yield* failure(guestApi.rejectInvitation(key))).toBe("NotFound")
    }),
  ),
)
