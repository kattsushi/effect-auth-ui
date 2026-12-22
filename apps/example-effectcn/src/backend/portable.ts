import { sessionSource } from "../auth/admin/sessions.ts"
import * as Admin from "@effect-auth-ui/admin"
import * as AdminHttp from "../auth/admin/http.ts"
import { memberPages, Summary } from "../auth/admin/directory.ts"
import * as OrganizationsHttp from "../auth/organizations/http.ts"
import * as InvitationMail from "../auth/organizations/invitation-mail.ts"
import * as Organizations from "@effect-auth-ui/organizations/Operations"
import { EmailDelivery, Http, Sessions, WebCrypto } from "@yielded/auth"
import type { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as SqlClient from "effect/sql/SqlClient"
import { initializePrivileges, makePrivileges } from "../auth/admin/privileges.ts"
import { organizationPolicy } from "../auth/organizations/membership.ts"
import type * as SqlError from "effect/sql/SqlError"
import { accountServices, type AccountKeys, verifiedEmail } from "./account.ts"
import { account } from "./server.ts"

const Detail = Schema.Struct({ ...Admin.User.fields, emailDomain: Schema.String })
const unavailable = () => new Admin.DirectoryUnavailable()

const initialize = Effect.gen(function* () {
  yield* initializePrivileges
  yield* Organizations.initialize
  yield* Organizations.initializeRoleEditor
})

export function portableApi(
  origin: string,
  database: Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>,
  keys: AccountKeys | undefined,
  delivery: EmailDelivery.EmailDelivery["Service"] = {
    send: () => Effect.fail(EmailDelivery.EmailNotAccepted.make({})),
  },
) {
  const http = Http.make(account, { origin })
  const features = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const { requireSession } = yield* account
    const isActive = (id: SubjectId) =>
      sql`SELECT 1 FROM members WHERE id = ${id} AND status = 'active'`.pipe(
        Effect.map((rows) => rows.length === 1),
      )
    const identity = {
      requireSession,
      isActive,
      verifiedEmail: (id: SubjectId) =>
        verifiedEmail(id).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
    }
    const columns = sql`id AS subjectId, displayName, email, status`
    const source: Admin.Source<typeof Detail.Type, typeof Summary.Type> = {
      ...sessionSource({
        repository: yield* account.sessions.SessionRepository,
        persistence: yield* account.sessions.StatefulSessionPersistence,
        revision: (id) =>
          sql`SELECT revision FROM members WHERE id = ${id} AND status = 'active'`.pipe(
            Effect.flatMap((rows) =>
              Schema.decodeUnknownEffect(Sessions.SecurityRevision)(rows[0]?.["revision"]),
            ),
            Effect.mapError(unavailable),
          ),
      }),
      page: memberPages(sql, true),
      search: (query, limit) =>
        sql<Admin.User>`SELECT ${columns} FROM members
      WHERE instr(lower(displayName), lower(${query})) OR instr(lower(email), lower(${query}))
      ORDER BY displayName COLLATE NOCASE, id LIMIT ${limit}`.pipe(Effect.mapError(unavailable)),
      find: (id) =>
        sql<
          typeof Detail.Type
        >`SELECT ${columns}, substr(email, instr(email, '@') + 1) AS emailDomain
      FROM members WHERE id = ${id}`.pipe(
          Effect.map((rows) => rows[0] ?? null),
          Effect.mapError(unavailable),
        ),
    }
    const users = Admin.make({
      requireSession,
      source,
      userSchema: Detail,
      searchSchema: Summary,
    })
    const roles = yield* makePrivileges(
      requireSession,
      (id) => isActive(id).pipe(Effect.mapError(unavailable)),
      true,
    )
    const organizations = yield* Organizations.make({
      ...organizationPolicy,
      memberIdentities: ({ subjectIds }) =>
        sql<{ id: SubjectId; name: string; email: string }>`
          SELECT id, "displayName" AS name, email FROM members WHERE ${sql.in("id", subjectIds)} AND status = 'active'
        `.pipe(
          Effect.map((rows) => new Map(rows.map(({ id, name, email }) => [id, { name, email }]))),
        ),
      ...identity,
      options: { allowSlug: true },
      roleEditor: { actions: ["reports.read", "reports.export", "members.manage"] },
      globalAuthorization: roles.authorization,
    })
    return Layer.merge(
      AdminHttp.routes(http, { users, roles }),
      OrganizationsHttp.routes(http, {
        organizations,
        identity,
        roleEditor: true,
        globalSearch: true,
        notify: InvitationMail.notify(delivery),
      }),
    )
  })
  const routes = Layer.merge(http.routes(), Layer.unwrap(features)).pipe(
    Layer.provide([http.layer, Layer.effectDiscard(initialize)]),
    Layer.provide(accountServices(delivery, keys)),
    Layer.provide([database, WebCrypto.layer, HttpServer.layerServices]),
  )
  return HttpRouter.toWebHandler(routes, { disableLogger: true })
}
