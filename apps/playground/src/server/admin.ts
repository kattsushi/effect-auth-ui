import { sessionSource } from "../../../../registry/server/admin/sessions.ts"
import * as Admin from "@effect-auth-ui/admin"
import * as AdminHttp from "../../../../registry/server/admin/http.ts"
import { memberPages, Summary } from "../../../../registry/server/admin/directory.ts"
import {
  initializePrivileges,
  makePrivileges,
} from "../../../../registry/server/admin/privileges.ts"
import { Sessions } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as SqlClient from "effect/sql/SqlClient"
import { account } from "./auth.ts"
import { directory, server, type AuthHttp, type ServerOptions } from "./server.ts"

const Detail = Schema.Struct({ ...Admin.User.fields, emailDomain: Schema.String })
const unavailable = () => new Admin.DirectoryUnavailable()

export const adminRoutes = (http: AuthHttp, manageOrganizationRoles = false) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const columns = sql`id AS "subjectId", "displayName", email, status`
    const position = sql.onDialectOrElse({
      pg: () => sql`strpos`,
      orElse: () => sql`instr`,
    })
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
      WHERE ${position}(lower("displayName"), lower(${query})) > 0
         OR ${position}(lower(email), lower(${query})) > 0
      ORDER BY lower("displayName"), id LIMIT ${limit}`.pipe(Effect.mapError(unavailable)),
      find: (id) =>
        sql<
          typeof Detail.Type
        >`SELECT ${columns}, substr(email, ${position}(email, '@') + 1) AS "emailDomain"
      FROM members WHERE id = ${id}`.pipe(
          Effect.map((rows) => rows[0] ?? null),
          Effect.mapError(unavailable),
        ),
    }
    const { requireSession, isActive } = yield* directory
    const roles = yield* makePrivileges(
      requireSession,
      (id) => isActive(id).pipe(Effect.mapError(unavailable)),
      manageOrganizationRoles,
    )
    const users = Admin.make({
      requireSession,
      source,
      userSchema: Detail,
      searchSchema: Summary,
    })
    const routes = AdminHttp.routes(http, { users, roles }).pipe(
      Layer.provide(Layer.effectDiscard(initializePrivileges)),
    )
    return { routes, authorization: roles.authorization }
  })
export function createAdminHandler(options: ServerOptions) {
  const { http, serve } = server(options)
  return serve(Layer.unwrap(adminRoutes(http).pipe(Effect.map(({ routes }) => routes))))
}
