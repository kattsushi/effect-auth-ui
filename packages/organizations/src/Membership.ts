import * as Organizations from "./Organizations.js"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"
import { prepareCreation } from "./internal.js"
import {
  access,
  denied,
  insertMembership,
  invalidPolicy,
  type Options as AccessOptions,
} from "./access.js"
import { error, organization, unavailable } from "./guard.js"

export type { ResolveRoles } from "./access.js"

export type Options<E, R, ActiveError = unknown> = AccessOptions<E, R, ActiveError> & {
  /**
   * Optional application policy and batch lookup inside the authorized transaction.
   * Return only fields this actor may see. Omit unavailable subjects and fields.
   * Avatar paths must be application-controlled (root-relative or trusted HTTPS).
   */
  readonly memberIdentities?: (scope: {
    readonly actor: SubjectId
    readonly organizationId: Organizations.OrganizationId
    readonly subjectIds: ReadonlyArray<SubjectId>
  }) => Effect.Effect<ReadonlyMap<SubjectId, Organizations.MemberIdentity>, unknown>
}

/** Share the administrator guard so grant withdrawals serialize with member changes. */
export const initialize = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* TransactionGuard.initialize(sql)
      yield* sql`CREATE TABLE IF NOT EXISTS eau_organizations (
      id TEXT PRIMARY KEY NOT NULL, creator_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT UNIQUE
    )`
      yield* sql`CREATE INDEX IF NOT EXISTS eau_organizations_creator ON eau_organizations (creator_id)`
      yield* sql`CREATE TABLE IF NOT EXISTS eau_memberships (
      organization_id TEXT NOT NULL REFERENCES eau_organizations(id), subject_id TEXT NOT NULL,
      is_owner INTEGER NOT NULL CHECK (is_owner IN (0,1)),
      PRIMARY KEY (organization_id, subject_id)
    )`
      yield* sql`CREATE INDEX IF NOT EXISTS eau_memberships_subject ON eau_memberships (subject_id)`
      yield* sql`CREATE TABLE IF NOT EXISTS eau_membership_roles (
        organization_id TEXT NOT NULL, subject_id TEXT NOT NULL, role_id TEXT NOT NULL,
        PRIMARY KEY (organization_id, subject_id, role_id),
        FOREIGN KEY (organization_id, subject_id) REFERENCES eau_memberships(organization_id, subject_id) ON DELETE CASCADE
      )`
      yield* sql`CREATE TABLE IF NOT EXISTS eau_organization_selections (
      subject_id TEXT NOT NULL, session_id TEXT NOT NULL, organization_id TEXT NOT NULL,
      PRIMARY KEY (subject_id, session_id),
      FOREIGN KEY (organization_id, subject_id) REFERENCES eau_memberships(organization_id, subject_id) ON DELETE CASCADE
    )`
    }),
  )
})

type Change =
  | { readonly kind: "remove" }
  | { readonly kind: "ownership"; readonly value: boolean }
  | { readonly kind: "roles"; readonly value: Organizations.Roles }

export const make = <E, R, ActiveError = unknown>(input: Options<E, R, ActiveError>) =>
  Effect.gen(function* () {
    const {
      sql,
      random,
      locked,
      actor,
      active,
      config,
      authorization,
      manager,
      checkRoles,
      insertRoles,
    } = yield* access(input)
    type Session = Effect.Success<typeof actor>
    const save = ({ subjectId, sessionId }: Session, id: string) =>
      sql`INSERT INTO eau_organization_selections (subject_id, session_id, organization_id) VALUES (${subjectId}, ${sessionId}, ${id})
        ON CONFLICT (subject_id, session_id) DO UPDATE SET organization_id = excluded.organization_id`.pipe(
        Effect.asVoid,
      )

    const create = (input: Organizations.CreateInput) =>
      locked((session) =>
        Effect.gen(function* () {
          const data = yield* prepareCreation(config, session.subjectId, input)
          if (config.organizationLimit !== undefined) {
            const [row] =
              yield* sql`SELECT COUNT(*) AS total FROM eau_organizations WHERE creator_id = ${session.subjectId}`
            if (Number(row?.["total"]) >= config.organizationLimit)
              return yield* error("OrganizationLimit")
          }
          const organizationId = yield* random.uuidV4()
          const inserted = yield* sql`INSERT INTO eau_organizations (id, creator_id, name, slug)
      VALUES (${organizationId}, ${session.subjectId}, ${data.name}, ${data.slug ?? null}) ON CONFLICT (slug) DO NOTHING RETURNING id`
          if (!inserted.length) return yield* error("SlugTaken")
          yield* insertMembership(
            sql,
            organizationId,
            { subjectId: session.subjectId, isOwner: true },
            config.membershipLimit,
          )
          if (!config.keepCurrentActiveOrganization) yield* save(session, organizationId)
          return { organizationId, ...data } satisfies Organizations.Organization
        }),
      )
    const listMine = () =>
      Effect.gen(function* () {
        const session = yield* actor
        const rows =
          yield* sql`SELECT o.id, o.name, o.slug FROM eau_organizations o JOIN eau_memberships m ON m.organization_id = o.id
      WHERE m.subject_id = ${session.subjectId} ORDER BY o.name, o.id`.pipe(
            Effect.mapError(unavailable),
          )
        return yield* Effect.forEach(rows, organization)
      })
    const current = () =>
      Effect.gen(function* () {
        const session = yield* actor
        const [row] = yield* sql`SELECT o.id, o.name, o.slug FROM eau_organization_selections s
      JOIN eau_memberships m ON m.organization_id = s.organization_id AND m.subject_id = s.subject_id
      JOIN eau_organizations o ON o.id = m.organization_id
      WHERE s.subject_id = ${session.subjectId} AND s.session_id = ${session.sessionId}`.pipe(
          Effect.mapError(unavailable),
        )
        return row ? yield* organization(row) : null
      })
    const select = (id: Organizations.OrganizationId | null) =>
      locked((session) =>
        Effect.gen(function* () {
          if (id === null) {
            yield* sql`DELETE FROM eau_organization_selections WHERE subject_id = ${session.subjectId} AND session_id = ${session.sessionId}`
            return
          }
          if (!Schema.is(Organizations.OrganizationId)(id)) return yield* error("InvalidInput")
          const membership =
            yield* sql`SELECT 1 FROM eau_memberships WHERE subject_id = ${session.subjectId} AND organization_id = ${id}`
          if (!membership.length) return yield* error("NotFound")
          yield* save(session, id)
        }),
      )
    const listRoles = (id: Organizations.OrganizationId) =>
      locked((session) =>
        manager(id, session.subjectId).pipe(
          Effect.map((access): Organizations.Roles => access.assignable),
        ),
      )
    const listMembers = (id: Organizations.OrganizationId) =>
      locked((session) =>
        Effect.gen(function* () {
          const access = yield* manager(id, session.subjectId)
          const rows =
            yield* sql`SELECT m.subject_id AS subject, m.is_owner AS ownership, r.role_id AS role
            FROM eau_memberships m LEFT JOIN eau_membership_roles r
            ON m.organization_id = r.organization_id AND m.subject_id = r.subject_id
            WHERE m.organization_id = ${id} ORDER BY m.subject_id, r.role_id`
          const members = new Map<
            SubjectId,
            { subjectId: SubjectId; isOwner: boolean; roles: Array<string> }
          >()
          for (const row of rows) {
            const subjectId = yield* Schema.decodeUnknownEffect(SubjectId)(row["subject"]).pipe(
              Effect.mapError(unavailable),
            )
            const member = members.get(subjectId) ?? {
              subjectId,
              isOwner: row["ownership"] === 1,
              roles: Array.empty<string>(),
            }
            const role = row["role"]
            if (role !== null) {
              if (typeof role !== "string" || !access.known.has(role)) return yield* invalidPolicy()
              member.roles.push(role)
            }
            members.set(subjectId, member)
          }
          const profiles = input.memberIdentities
            ? yield* input
                .memberIdentities({
                  actor: session.subjectId,
                  organizationId: id,
                  subjectIds: [...members.keys()],
                })
                .pipe(Effect.mapError(unavailable))
            : undefined
          const projected = Array.map([...members.values()], (member) => {
            const identity = profiles?.get(member.subjectId)
            if (!identity) return member
            // A host record must never override ownership, roles or the action target.
            return {
              ...member,
              ...(identity.name ? { name: identity.name } : {}),
              ...(identity.email ? { email: identity.email } : {}),
              ...(identity.avatar ? { avatar: identity.avatar } : {}),
            }
          })
          return yield* Schema.decodeEffect(Schema.Array(Organizations.Membership))(projected).pipe(
            Effect.mapError(unavailable),
          )
        }),
      )
    const change = (id: string, target: SubjectId, change: Change) =>
      locked((session) =>
        Effect.gen(function* () {
          const access = yield* manager(id, session.subjectId)
          const [row] =
            yield* sql`SELECT is_owner AS ownership FROM eau_memberships WHERE organization_id = ${id} AND subject_id = ${target}`
          if (!row) return yield* error("NotFound")
          const owner = row["ownership"] === 1
          if (!access.privileged && (owner || change.kind === "ownership"))
            return yield* denied(id, session.subjectId)
          if (change.kind !== "remove" && !(yield* active(target)))
            return yield* error("InactiveSubject")
          if (change.kind === "roles") {
            const roles = yield* checkRoles(id, session.subjectId, access, change.value)
            yield* sql`DELETE FROM eau_membership_roles WHERE organization_id = ${id} AND subject_id = ${target}`
            yield* insertRoles(id, target, roles)
            return
          }
          if (change.kind === "ownership" && typeof change.value !== "boolean")
            return yield* error("InvalidInput")
          if (owner && (change.kind === "remove" || !change.value)) {
            const others =
              yield* sql`SELECT subject_id AS subject FROM eau_memberships WHERE organization_id = ${id} AND is_owner = 1 AND subject_id <> ${target}`
            let survivor = false
            for (const other of others) {
              const subject = yield* Schema.decodeUnknownEffect(SubjectId)(other["subject"]).pipe(
                Effect.mapError(unavailable),
              )
              if (yield* active(subject)) {
                survivor = true
                break
              }
            }
            if (!survivor) return yield* error("LastOwner")
          }
          if (change.kind === "remove") {
            yield* sql`DELETE FROM eau_membership_roles WHERE organization_id = ${id} AND subject_id = ${target}`
            yield* sql`DELETE FROM eau_organization_selections WHERE organization_id = ${id} AND subject_id = ${target}`
            yield* sql`DELETE FROM eau_memberships WHERE organization_id = ${id} AND subject_id = ${target}`
          } else {
            yield* sql`UPDATE eau_memberships SET is_owner = ${change.value ? 1 : 0} WHERE organization_id = ${id} AND subject_id = ${target}`
          }
        }),
      )
    return {
      create,
      listMine,
      select,
      current,
      authorization,
      listMembers,
      listRoles,
      changeRoles: (
        id: Organizations.OrganizationId,
        target: SubjectId,
        roles: Organizations.Roles,
      ) => change(id, target, { kind: "roles", value: roles }),
      setOwner: (id: Organizations.OrganizationId, target: SubjectId, isOwner: boolean) =>
        change(id, target, { kind: "ownership", value: isOwner }),
      removeMember: (id: Organizations.OrganizationId, target: SubjectId) =>
        change(id, target, { kind: "remove" }),
    }
  })
