import * as Authorization from "@effect-auth-ui/core/Authorization"
import * as Organizations from "./Organizations.js"
import * as Layer from "effect/Layer"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as SqlClient from "effect/sql/SqlClient"
import { resolveOptions } from "./internal.js"
import { guard, type Identity, error } from "./guard.js"

/** Internal: only call inside a guarded transaction, after validating admission. */
export const insertMembership = (
  sql: SqlClient.SqlClient,
  organizationId: string,
  member: Pick<Organizations.Membership, "subjectId" | "isOwner">,
  limit: number | undefined,
) =>
  Effect.gen(function* () {
    if (limit !== undefined) {
      const [row] =
        yield* sql`SELECT COUNT(*) AS total FROM eau_memberships WHERE organization_id = ${organizationId}`
      if (Number(row?.["total"]) >= limit) return yield* error("MembershipLimit")
    }
    yield* sql`INSERT INTO eau_memberships (organization_id, subject_id, is_owner) VALUES (${organizationId}, ${member.subjectId}, ${member.isOwner ? 1 : 0})`
  })

export type LoadRoles = (
  id: Organizations.OrganizationId,
) => Effect.Effect<
  ReadonlyArray<Organizations.RoleDefinition>,
  Authorization.AuthorizationUnavailable
>

export const presets: ReadonlyArray<Organizations.RoleDefinition> = [
  { id: "admin", actions: ["members.manage"], inherits: [] },
  { id: "member", actions: [], inherits: [] },
]
export const defaults: LoadRoles = () => Effect.succeed(presets)

export type ResolveRoles = (
  definitions: ReadonlyArray<Organizations.RoleDefinition>,
) => Effect.Effect<
  {
    readonly effective: ReadonlyMap<string, ReadonlyArray<string>>
    readonly check: (
      subject: SubjectId,
      permission: Authorization.Permission,
      assigned: Organizations.Roles,
    ) => Effect.Effect<boolean, Authorization.AuthorizationUnavailable>
  },
  Authorization.AuthorizationUnavailable
>

export const invalidPolicy = () => new Authorization.AuthorizationUnavailable()
const catalog = (load: LoadRoles, id: string) => load(id).pipe(Effect.flatMap(validateCatalog))
export const validateCatalog = (definitions: ReadonlyArray<Organizations.RoleDefinition>) =>
  Effect.gen(function* () {
    if (!Schema.is(Schema.Array(Organizations.RoleDefinition))(definitions))
      return yield* invalidPolicy()
    const names = Array.map(definitions, (role) => role.id)
    if (!Schema.is(Organizations.Roles)(names)) return yield* invalidPolicy()
    const known = new Set(names)
    for (const role of definitions) {
      for (const parent of role.inherits) {
        if (!known.has(parent)) return yield* invalidPolicy()
      }
    }
    return { definitions, names, known }
  })

const assignments = (
  sql: SqlClient.SqlClient,
  id: string,
  subject: SubjectId,
  known: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    const rows = yield* sql`SELECT r.role_id AS role FROM eau_membership_roles r
      JOIN eau_memberships m ON m.organization_id = r.organization_id AND m.subject_id = r.subject_id
      WHERE r.organization_id = ${id} AND r.subject_id = ${subject} ORDER BY r.role_id`.pipe(
      Effect.mapError(invalidPolicy),
    )
    const names = Array.map(rows, (row) => row["role"])
    if (!Schema.is(Organizations.Roles)(names) || !Array.every(names, (name) => known.has(name)))
      return yield* invalidPolicy()
    return names
  })

export const denied = (id: string, subjectId: SubjectId) =>
  new Authorization.PermissionDenied({
    subjectId,
    permission: { scope: { _tag: "Organization", organizationId: id }, action: "members.manage" },
  })

export type Options<E, R, ActiveError = unknown> = Identity<E, R, ActiveError> & {
  readonly resolveRoles: ResolveRoles
  readonly loadRoles?: LoadRoles
  readonly options?: Organizations.Options
}

export const access = <E, R, ActiveError>(input: Options<E, R, ActiveError>) =>
  Effect.gen(function* () {
    const {
      requireSession,
      isActive,
      options = {},
      globalAuthorization,
      loadRoles = defaults,
      resolveRoles,
    } = input
    const config = yield* resolveOptions(options)
    const session = yield* guard(input)
    const { sql } = session
    const random = yield* SecureRandom.SecureRandom.pipe(
      Effect.provide(SecureRandom.layerWebCrypto),
    )
    const authorization = Layer.effect(
      Authorization.Service,
      Effect.gen(function* () {
        const services = yield* Effect.context<R>()
        return Authorization.Service.of({
          check: (subject, permission) =>
            Effect.gen(function* () {
              if (permission.scope._tag !== "Organization" || permission.action.includes(":"))
                return false
              const session = yield* requireSession.pipe(
                Effect.provideContext(services),
                Effect.mapError(invalidPolicy),
              )
              if (
                subject !== session.subjectId ||
                !(yield* isActive(subject).pipe(Effect.mapError(invalidPolicy)))
              )
                return false
              const id = permission.scope.organizationId
              const roles = yield* catalog(loadRoles, id)
              const assigned = yield* assignments(sql, id, subject, roles.known)
              const graph = yield* resolveRoles(roles.definitions)
              return yield* graph.check(subject, permission, assigned)
            }),
        })
      }),
    )
    // A real ownership bit or a live Global grant is required for privileged changes.
    // Evaluate delegated management from exactly the catalog used for this operation.
    const managementAccess = (
      id: string,
      subject: SubjectId,
      action: "organizations.members.manage" | "organizations.roles.manage",
    ) =>
      Effect.gen(function* () {
        if (!Schema.is(Organizations.OrganizationId)(id)) return yield* error("InvalidInput")
        const [member] =
          yield* sql`SELECT is_owner AS ownership FROM eau_memberships WHERE organization_id = ${id} AND subject_id = ${subject}`
        const privileged =
          member?.["ownership"] === 1 ||
          (globalAuthorization !== undefined &&
            (yield* Authorization.requirePermission(subject, {
              scope: { _tag: "Global" },
              action,
            }).pipe(
              Effect.provide(globalAuthorization),
              Effect.as(true),
              Effect.catchTag("PermissionDenied", () => Effect.succeed(false)),
            )))
        if (!privileged && action === "organizations.roles.manage")
          return yield* new Authorization.PermissionDenied({
            subjectId: subject,
            permission: { scope: { _tag: "Global" }, action },
          })
        if (!privileged && (!member || !config.allowLocalAdminManagement))
          return yield* denied(id, subject)
        const [exists] = yield* sql`SELECT 1 FROM eau_organizations WHERE id = ${id}`
        if (!exists) return yield* error("NotFound")
        return privileged
      })
    const manager = (id: string, subject: SubjectId) =>
      Effect.gen(function* () {
        const privileged = yield* managementAccess(id, subject, "organizations.members.manage")
        const roles = yield* catalog(loadRoles, id)
        const graph = yield* resolveRoles(roles.definitions)
        if (privileged) return { known: roles.known, privileged, assignable: roles.names }
        const assigned = yield* assignments(sql, id, subject, roles.known)
        const allowed = yield* graph.check(
          subject,
          { scope: { _tag: "Organization", organizationId: id }, action: "members.manage" },
          assigned,
        )
        if (allowed !== true) return yield* denied(id, subject)
        return { known: roles.known, privileged, assignable: assigned }
      })
    const checkRoles = (
      id: string,
      subject: SubjectId,
      access: Effect.Success<ReturnType<typeof manager>>,
      input: Organizations.Roles,
    ) =>
      Effect.gen(function* () {
        const roles = yield* Schema.decodeEffect(Organizations.Roles)(input).pipe(
          Effect.mapError(() => error("InvalidInput")),
        )
        if (!Array.every(roles, (role) => access.known.has(role)))
          return yield* error("InvalidInput")
        const allowed = new Set(access.assignable)
        if (!Array.every(roles, (role) => allowed.has(role))) return yield* denied(id, subject)
        return roles
      })
    const insertRoles = (id: string, target: SubjectId, roles: Organizations.Roles) =>
      Effect.gen(function* () {
        for (const role of roles) {
          yield* sql`INSERT INTO eau_membership_roles (organization_id, subject_id, role_id) VALUES (${id}, ${target}, ${role})`
        }
      })
    return {
      ...session,
      random,
      config,
      authorization,
      managementAccess,
      manager,
      checkRoles,
      insertRoles,
    }
  })
