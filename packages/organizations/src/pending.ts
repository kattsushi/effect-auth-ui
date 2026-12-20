import * as Organizations from "./Organizations.js"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as SqlClient from "effect/sql/SqlClient"
import { unavailable } from "./guard.js"

export const roleJson = Schema.fromJsonString(Organizations.Roles)

export const pending = (
  sql: SqlClient.SqlClient,
  filter: { id: string; invitationId?: string } | { email: Organizations.Invitation["email"] },
) =>
  Effect.gen(function* () {
    const scope =
      "id" in filter ? sql`i.organization_id = ${filter.id}` : sql`i.email = ${filter.email}`
    const where =
      "id" in filter && filter.invitationId !== undefined
        ? sql`${scope} AND i.id = ${filter.invitationId}`
        : scope
    const now = yield* Clock.currentTimeMillis
    const rows =
      yield* sql`SELECT i.id, i.organization_id, o.name, i.email, i.roles, i.expires_at FROM eau_invitations i
    JOIN eau_organizations o ON i.organization_id = o.id WHERE ${where} AND i.expires_at > ${now} ORDER BY i.expires_at, i.id`
    return yield* Effect.forEach(rows, (row) => decodeInvitation(row))
  })

export const status = Schema.Literals(["pending", "accepted", "rejected", "revoked", "expired"])

// Called under the same organization write guard as the pending-row mutation.
export const archive = (
  sql: SqlClient.SqlClient,
  where: import("effect/sql/Statement").Fragment,
  result: Exclude<typeof status.Type, "pending">,
) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* sql`INSERT INTO eau_invitation_history (id, organization_id, email, roles, expires_at, status, closed_at)
    SELECT id, organization_id, email, roles, expires_at, ${result}, ${result === "expired" ? sql`expires_at` : sql`${now}`} FROM eau_invitations WHERE ${where}`
  })

export const history = (sql: SqlClient.SqlClient, id: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const rows =
      yield* sql`SELECT i.id, i.organization_id, o.name, i.email, i.roles, i.expires_at, i.status FROM (
  SELECT id, organization_id, email, roles, expires_at, CASE WHEN expires_at > ${now} THEN 'pending' ELSE 'expired' END AS status, expires_at AS event_at FROM eau_invitations WHERE organization_id=${id}
  UNION ALL
  SELECT id, organization_id, email, roles, expires_at, status, closed_at AS event_at FROM eau_invitation_history WHERE organization_id=${id}
 ) i JOIN eau_organizations o ON i.organization_id = o.id ORDER BY i.event_at DESC, i.id`
    return yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const data = yield* decodeInvitation(row)
        return {
          ...data,
          status: yield* Schema.decodeUnknownEffect(status)(row["status"]).pipe(
            Effect.mapError(unavailable),
          ),
        }
      }),
    )
  })

const decodeInvitation = (row: Readonly<Record<string, unknown>>) =>
  Effect.gen(function* () {
    const roles = yield* Schema.decodeUnknownEffect(roleJson)(row["roles"])
    return yield* Schema.decodeUnknownEffect(Organizations.Invitation)({
      invitationId: row["id"],
      organizationId: row["organization_id"],
      organizationName: row["name"],
      email: row["email"],
      roles,
      expiresAt: Number(row["expires_at"]),
    })
  }).pipe(Effect.mapError(unavailable))
