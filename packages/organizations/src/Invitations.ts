import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"
import * as Organizations from "./Organizations.js"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import { access, insertMembership, type Options } from "./access.js"
import { error, unavailable } from "./guard.js"
import { archive, history, pending, roleJson, type status } from "./pending.js"

export type InvitationStatus = typeof status.Type

export const initialize = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const setup = Effect.gen(function* () {
    yield* sql`CREATE TABLE IF NOT EXISTS eau_invitations (
        id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES eau_organizations(id),
        inviter_id TEXT NOT NULL, email TEXT NOT NULL, roles TEXT NOT NULL, expires_at BIGINT NOT NULL,
        UNIQUE (organization_id, email)
      )`
    yield* sql`CREATE TABLE IF NOT EXISTS eau_invitation_history (
      id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES eau_organizations(id),
      email TEXT NOT NULL, roles TEXT NOT NULL, expires_at BIGINT NOT NULL, status TEXT NOT NULL, closed_at BIGINT NOT NULL
    )`
    yield* sql`CREATE INDEX IF NOT EXISTS eau_invitation_events ON eau_invitation_history (organization_id, closed_at)`
    yield* sql`CREATE INDEX IF NOT EXISTS eau_invitations_inbox ON eau_invitations (email, expires_at)`
  })
  yield* sql.onDialectOrElse({
    pg: () => TransactionGuard.withSchemaLock(setup),
    orElse: () => sql.withTransaction(setup),
  })
})

export const make = <E, R, ActiveError = unknown, EmailError = unknown>(
  input: Options<E, R, ActiveError> & {
    readonly verifiedEmail?: (id: SubjectId) => Effect.Effect<string | null, EmailError>
  },
) =>
  Effect.gen(function* () {
    const { verifiedEmail } = input
    const { sql, random, locked, active, config, manager, checkRoles, insertRoles } =
      yield* access(input)
    const recipient = (subject: SubjectId) =>
      Effect.gen(function* () {
        if (!verifiedEmail) return yield* unavailable()
        const address = yield* verifiedEmail(subject).pipe(Effect.mapError(unavailable))
        return address === null
          ? null
          : yield* Schema.decodeEffect(Organizations.InviteInput.fields.email)(address).pipe(
              Effect.mapError(unavailable),
            )
      })
    const invite = (id: Organizations.OrganizationId, input: Organizations.InviteInput) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const access = yield* manager(id, subjectId)
          const data = yield* Schema.decodeEffect(Organizations.InviteInput)(input, {
            onExcessProperty: "error",
          }).pipe(Effect.mapError(() => error("InvalidInput")))
          const roles = yield* checkRoles(id, subjectId, access, data.roles)
          const encoded = yield* Schema.encodeEffect(roleJson)(roles).pipe(
            Effect.mapError(unavailable),
          )
          const invitationId = yield* random.uuidV4()
          const now = yield* Clock.currentTimeMillis
          const expiresAt = now + 7 * 24 * 60 * 60 * 1000
          const where = sql`organization_id = ${id} AND expires_at <= ${now}`
          yield* archive(sql, where, "expired")
          yield* sql`DELETE FROM eau_invitations WHERE ${where}`
          const inserted =
            yield* sql`INSERT INTO eau_invitations (id, organization_id, inviter_id, email, roles, expires_at)
        VALUES (${invitationId}, ${id}, ${subjectId}, ${data.email}, ${encoded}, ${expiresAt})
        ON CONFLICT (organization_id, email) DO NOTHING RETURNING id`
          if (!inserted.length) return yield* error("InvitationPending")
          const [row] = yield* sql`SELECT name FROM eau_organizations WHERE id = ${id}`
          return yield* Schema.decodeUnknownEffect(Organizations.Invitation)({
            invitationId,
            organizationId: id,
            organizationName: row?.["name"],
            email: data.email,
            roles,
            expiresAt,
          }).pipe(Effect.mapError(unavailable))
        }),
      )
    const listInvitations = (id: Organizations.OrganizationId) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          yield* manager(id, subjectId)
          return yield* pending(sql, { id })
        }),
      )
    const listMyInvitations = () =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const email = yield* recipient(subjectId)
          return email === null ? [] : yield* pending(sql, { email })
        }),
      )
    const revokeInvitation = (id: Organizations.OrganizationId, invitationId: string) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          yield* manager(id, subjectId)
          const now = yield* Clock.currentTimeMillis
          const where = sql`organization_id = ${id} AND id = ${invitationId} AND expires_at > ${now}`
          yield* archive(sql, where, "revoked")
          const removed = yield* sql`DELETE FROM eau_invitations WHERE ${where} RETURNING id`
          if (!removed.length) return yield* error("NotFound")
        }),
      )
    const acceptInvitation = (invitationId: string) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const email = yield* recipient(subjectId)
          if (email === null) return yield* error("NotFound")
          const now = yield* Clock.currentTimeMillis
          const where = sql`id = ${invitationId} AND email = ${email} AND expires_at > ${now}`
          yield* archive(sql, where, "accepted")
          // Claim once; any subsequent failure rolls the claim back with the membership.
          const [row] = yield* sql`DELETE FROM eau_invitations WHERE ${where}
        RETURNING organization_id, inviter_id, roles`
          if (!row) return yield* error("NotFound")
          const id = yield* Schema.decodeUnknownEffect(Organizations.OrganizationId)(
            row["organization_id"],
          ).pipe(Effect.mapError(unavailable))
          const inviter = yield* Schema.decodeUnknownEffect(SubjectId)(row["inviter_id"]).pipe(
            Effect.mapError(unavailable),
          )
          if (!(yield* active(inviter))) return yield* error("InactiveSubject")
          const access = yield* manager(id, inviter)
          const roles = yield* Schema.decodeUnknownEffect(roleJson)(row["roles"]).pipe(
            Effect.mapError(unavailable),
          )
          yield* checkRoles(id, inviter, access, roles)
          const existing =
            yield* sql`SELECT 1 FROM eau_memberships WHERE organization_id = ${id} AND subject_id = ${subjectId}`
          if (existing.length) return yield* error("AlreadyMember")
          yield* insertMembership(sql, id, { subjectId, isOwner: false }, config.membershipLimit)
          yield* insertRoles(id, subjectId, roles)
        }),
      )
    const invitationHistory = (id: Organizations.OrganizationId) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          yield* manager(id, subjectId)
          return yield* history(sql, id)
        }),
      )
    const rejectInvitation = (invitationId: string) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const email = yield* recipient(subjectId)
          if (email === null) return yield* error("NotFound")
          const now = yield* Clock.currentTimeMillis
          const where = sql`id=${invitationId} AND email=${email} AND expires_at > ${now}`
          yield* archive(sql, where, "rejected")
          const rows = yield* sql`DELETE FROM eau_invitations WHERE ${where} RETURNING id`
          if (!rows.length) return yield* error("NotFound")
        }),
      )
    const resendInvitation = (id: Organizations.OrganizationId, invitationId: string) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const permission = yield* manager(id, subjectId)
          const now = yield* Clock.currentTimeMillis
          const [row] =
            yield* sql`SELECT inviter_id, roles FROM eau_invitations WHERE id=${invitationId} AND organization_id=${id} AND expires_at > ${now}`
          if (!row) return yield* error("NotFound")
          const inviter = yield* Schema.decodeUnknownEffect(SubjectId)(row["inviter_id"]).pipe(
            Effect.mapError(unavailable),
          )
          if (!(yield* active(inviter))) return yield* error("InactiveSubject")
          const roles = yield* Schema.decodeUnknownEffect(roleJson)(row["roles"]).pipe(
            Effect.mapError(unavailable),
          )
          yield* checkRoles(id, subjectId, permission, roles)
          yield* checkRoles(id, inviter, yield* manager(id, inviter), roles)
          const [invitation] = yield* pending(sql, { id, invitationId })
          if (!invitation) return yield* error("NotFound")
          return invitation
        }),
      )
    return {
      invitationHistory,
      rejectInvitation,
      resendInvitation,
      invite,
      listInvitations,
      listMyInvitations,
      revokeInvitation,
      acceptInvitation,
    }
  })
