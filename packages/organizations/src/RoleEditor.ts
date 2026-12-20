import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"
import * as Organizations from "./Organizations.js"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equivalence from "effect/Equivalence"
import * as Schema from "effect/Schema"
import * as Digest from "effect/crypto/Digest"
import * as SqlClient from "effect/sql/SqlClient"
import {
  access,
  defaults,
  invalidPolicy,
  presets,
  type ResolveRoles,
  validateCatalog,
  type LoadRoles,
  type Options,
} from "./access.js"
import { error, unavailable } from "./guard.js"
import { archive, pending } from "./pending.js"

/** Opt in after initialize. One policy snapshot per organization; assignments stay normalized. */
export const initialize = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`CREATE TABLE IF NOT EXISTS eau_role_policies (
    organization_id TEXT PRIMARY KEY NOT NULL REFERENCES eau_organizations(id),
    nonce TEXT NOT NULL, definitions TEXT NOT NULL
  )`
}).pipe(TransactionGuard.withSchemaLock)

const invalidInput = () => error("InvalidInput")
const policyJson = Schema.fromJsonString(Schema.Array(Organizations.RoleDefinition))
const editorConfig = Schema.Struct({ actions: Organizations.RoleDefinition.fields.actions })

const resolvePolicy = (
  resolveRoles: ResolveRoles,
  custom: ReadonlyArray<Organizations.RoleDefinition>,
  actions: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const definitions = [...presets, ...custom]
    yield* validateCatalog(definitions).pipe(Effect.mapError(invalidInput))
    const graph = yield* resolveRoles(definitions).pipe(Effect.mapError(invalidInput))
    const allowed = new Set(actions)
    const roles = []
    for (const role of definitions) {
      const effective = graph.effective.get(role.id)
      if (!effective) return yield* invalidInput()
      roles.push({
        ...role,
        actions: [...role.actions],
        inherits: [...role.inherits],
        editable: !Array.some(presets, (p) => p.id === role.id),
        effective: [...effective].sort(),
      })
    }
    if (
      Array.some(
        roles,
        (role) => role.editable && Array.some(role.effective, (action) => !allowed.has(action)),
      )
    )
      return yield* invalidInput()
    return { definitions, roles }
  })

const readPolicy = (
  resolveRoles: ResolveRoles,
  sql: SqlClient.SqlClient,
  id: string,
  actions: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const [row] =
      yield* sql`SELECT nonce, definitions FROM eau_role_policies WHERE organization_id = ${id}`
    const custom = row
      ? yield* Schema.decodeUnknownEffect(policyJson)(row["definitions"], {
          onExcessProperty: "error",
        }).pipe(Effect.mapError(unavailable))
      : []
    const nonce = row
      ? yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(row["nonce"]).pipe(
          Effect.mapError(unavailable),
        )
      : undefined
    const policy = yield* resolvePolicy(resolveRoles, custom, actions).pipe(
      Effect.mapError(unavailable),
    )
    return { ...policy, custom, nonce }
  })

const propose = (
  custom: ReadonlyArray<Organizations.RoleDefinition>,
  change: Organizations.RoleChange,
) =>
  Effect.gen(function* () {
    const target = change.kind === "delete" ? change.id : change.role.id
    const exists = Array.some(custom, (role) => role.id === target)
    if (Array.some(presets, (role) => role.id === target) || exists === (change.kind === "create"))
      return yield* invalidInput()
    if (change.kind === "delete") {
      if (Array.some(custom, (role) => role.inherits.includes(target)))
        return yield* error("Conflict")
      return Array.filter(custom, (role) => role.id !== target)
    }
    if (change.kind === "create") return [...custom, change.role]
    return Array.map(custom, (role) => (role.id === target ? change.role : role))
  })

type CatalogRoles = Organizations.RoleCatalog["roles"]
const changedRoles = (before: CatalogRoles, after: CatalogRoles) => {
  const previous = new Map(Array.map(before, (role) => [role.id, role.effective]))
  const changed = new Set<string>()
  for (const role of after) {
    const old = previous.get(role.id)
    if (!old || !Array.makeEquivalence(Equivalence.String)(old, role.effective))
      changed.add(role.id)
    previous.delete(role.id)
  }
  return [...changed, ...previous.keys()]
}

const digest = (...values: ReadonlyArray<unknown>) =>
  Effect.gen(function* () {
    const service = yield* Digest.Digest
    const encoded = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(values).pipe(
      Effect.mapError(unavailable),
    )
    return yield* service.digestHex(Digest.sha256, new TextEncoder().encode(encoded))
  }).pipe(Effect.provide(Digest.layerWebCrypto))

const affectedMembers = (sql: SqlClient.SqlClient, id: string, roles: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const rows =
      yield* sql`SELECT subject_id, role_id FROM eau_membership_roles WHERE organization_id=${id} ORDER BY subject_id, role_id`
    const members = new Set<string>()
    for (const row of rows) {
      const role = yield* Schema.decodeUnknownEffect(Organizations.RoleId)(row["role_id"]).pipe(
        Effect.mapError(unavailable),
      )
      if (roles.has(role))
        members.add(
          yield* Schema.decodeUnknownEffect(SubjectId)(row["subject_id"]).pipe(
            Effect.mapError(unavailable),
          ),
        )
    }
    return [...members]
  })

// Probe inside each guarded plan, not once at startup: the invitations server may
// be installed later, or removed while live invitations still exist. Never turn
// a failed query into an empty impact set.
const pendingForPolicy = (sql: SqlClient.SqlClient, id: string) =>
  Effect.gen(function* () {
    const installed = yield* sql.onDialectOrElse({
      sqlite: () => sql`SELECT 1 FROM sqlite_master WHERE name = 'eau_invitations' COLLATE NOCASE`,
      pg: () => sql`SELECT 1 WHERE to_regclass('eau_invitations') IS NOT NULL`,
      // Unknown dialect: require a successful read rather than silently skip it.
      orElse: () => sql`SELECT 1`,
    })
    return installed.length ? yield* pending(sql, { id }) : []
  })

export type Config = typeof editorConfig.Type

export const make = <E, R, ActiveError = unknown>(
  input: Options<E, R, ActiveError> & { readonly roleEditor?: Config },
) =>
  Effect.gen(function* () {
    const { roleEditor, loadRoles: external, resolveRoles } = input
    const { sql, random, locked, managementAccess } = yield* access(input)
    if (external !== undefined && roleEditor !== undefined) return yield* error("InvalidOptions")
    const editor =
      roleEditor === undefined
        ? undefined
        : yield* Schema.decodeEffect(editorConfig)(roleEditor, { onExcessProperty: "error" }).pipe(
            Effect.mapError(() => error("InvalidOptions")),
          )
    const loadRoles: LoadRoles = editor
      ? (id) =>
          readPolicy(resolveRoles, sql, id, editor.actions).pipe(
            Effect.map((policy) => policy.definitions),
            Effect.mapError(invalidPolicy),
          )
      : (external ?? defaults)
    // Each public call reopens the snapshot under the same guard as membership and invitation writes.
    const openPolicy = (id: string, subject: SubjectId) =>
      Effect.gen(function* () {
        if (!editor) return yield* error("InvalidOptions")
        yield* managementAccess(id, subject, "organizations.roles.manage")
        const policy = yield* readPolicy(resolveRoles, sql, id, editor.actions)
        const nonce = policy.nonce ?? (yield* random.uuidV4())
        if (!policy.nonce) {
          yield* sql`INSERT INTO eau_role_policies (organization_id, nonce, definitions) VALUES (${id},${nonce},'[]')`
        }
        const revision = yield* digest(id, nonce, editor.actions, policy.custom)
        const view: Organizations.RoleCatalog = {
          actions: [...editor.actions],
          roles: policy.roles,
          revision,
        }
        return { view, nonce, custom: policy.custom }
      })
    const roleCatalog = (id: string) =>
      locked(({ subjectId }) => openPolicy(id, subjectId).pipe(Effect.map((state) => state.view)))
    const plan = (
      id: string,
      subject: SubjectId,
      input: Organizations.RoleChange,
      revision: string,
    ) =>
      Effect.gen(function* () {
        const { view, nonce, custom } = yield* openPolicy(id, subject)
        if (revision !== view.revision) return yield* error("Conflict")
        const change = yield* Schema.decodeEffect(Organizations.RoleChange)(input, {
          onExcessProperty: "error",
        }).pipe(Effect.mapError(invalidInput))
        const next = yield* propose(custom, change)
        const policy = yield* resolvePolicy(resolveRoles, next, view.actions)
        const roles = changedRoles(view.roles, policy.roles)
        const affected = new Set(roles)
        const members = yield* affectedMembers(sql, id, affected)
        const invitations = Array.map(
          Array.filter(yield* pendingForPolicy(sql, id), (i) =>
            Array.some(i.roles, (role) => affected.has(role)),
          ),
          (i) => i.invitationId,
        )
        // Never adopt orphan assignments from a previous external catalog.
        if (change.kind !== "update" && (members.length || invitations.length))
          return yield* error("Conflict")
        const confirmation = yield* digest(
          nonce,
          id,
          subject,
          revision,
          change,
          roles,
          members,
          invitations,
        )
        const impact: Organizations.RoleImpact = {
          roles,
          members: members.length,
          invitations: invitations.length,
          confirmation,
        }
        return { impact, next, invitations }
      })
    const previewRole = (id: string, change: Organizations.RoleChange, revision: string) =>
      locked(({ subjectId }) =>
        plan(id, subjectId, change, revision).pipe(Effect.map((result) => result.impact)),
      )
    const applyRole = (
      id: string,
      change: Organizations.RoleChange,
      revision: string,
      confirmation: string,
    ) =>
      locked(({ subjectId }) =>
        Effect.gen(function* () {
          const result = yield* plan(id, subjectId, change, revision)
          if (result.impact.confirmation !== confirmation) return yield* error("Conflict")
          const encoded = yield* Schema.encodeEffect(policyJson)(result.next).pipe(
            Effect.mapError(unavailable),
          )
          const nonce = yield* random.uuidV4()
          yield* sql`UPDATE eau_role_policies SET definitions=${encoded}, nonce=${nonce} WHERE organization_id=${id}`
          if (result.invitations.length) {
            // An older, separately installed invitations service may not have history yet.
            const history = yield* sql.onDialectOrElse({
              sqlite: () =>
                sql`SELECT 1 FROM sqlite_master WHERE name = 'eau_invitation_history' COLLATE NOCASE`,
              pg: () => sql`SELECT 1 WHERE to_regclass('eau_invitation_history') IS NOT NULL`,
              orElse: () => sql`SELECT 1`,
            })
            for (const invitation of result.invitations) {
              const where = sql`organization_id=${id} AND id=${invitation}`
              if (history.length) yield* archive(sql, where, "revoked")
              yield* sql`DELETE FROM eau_invitations WHERE ${where}`
            }
          }
        }),
      )
    return { roleCatalog, previewRole, applyRole, loadRoles }
  })
