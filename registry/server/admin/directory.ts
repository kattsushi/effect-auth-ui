import * as Directory from "@effect-auth-ui/admin/Directory"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as SqlClient from "effect/sql/SqlClient"

// Extend Detail independently of Summary. Only declared fields are disclosed.
export const Summary = Schema.Struct({
  ...Directory.User.fields,
  createdAt: Schema.optionalKey(Schema.Int),
})
export const Detail = Directory.makeUserSchema({
  displayName: Summary.fields.displayName,
  email: Summary.fields.email,
  status: Summary.fields.status,
})
export type Users = Directory.Source<typeof Detail.Type, typeof Summary.Type>

// Example members schema. Enable dates only for a real epoch-millisecond createdAt column.
export const memberPages =
  (sql: SqlClient.SqlClient, withCreatedAt = false): NonNullable<Users["page"]> =>
  (input, limit) => {
    const { query, status, sort, field, match, page } = input
    const unavailable = () => new Directory.DirectoryUnavailable()
    const byDate = sort === "newest" || sort === "oldest"
    if (byDate && !withCreatedAt) return Effect.fail(unavailable())
    const position = sql.onDialectOrElse({ pg: () => sql`strpos`, orElse: () => sql`instr` })
    const matches = (column: "displayName" | "email") => {
      const value = sql`lower(${sql(column)})`
      if (match === "exact") return sql`${value} = lower(${query})`
      const index = sql`${position}(${value}, lower(${query}))`
      return match === "startsWith" ? sql`${index} = 1` : sql`${index} > 0`
    }
    const name = matches("displayName")
    const email = matches("email")
    const either = field === "email" ? email : sql`(${name} OR ${email})`
    const search = field === "name" ? name : either
    const active = status === "active" ? sql`status = 'active'` : sql`status <> 'active'`
    const textKey =
      sort === "emailAsc" || sort === "emailDesc" ? sql`lower(email)` : sql`lower("displayName")`
    const key = byDate ? sql`"createdAt"` : textKey
    const direction =
      sort === "nameDesc" || sort === "emailDesc" || sort === "newest" ? sql`DESC` : sql`ASC`
    // The outer join keeps the real count even for an empty or now-out-of-range page.
    return sql<
      Directory.User & {
        readonly createdAt?: number | string | bigint | null
        readonly total: number | string | bigint
      }
    >`
    WITH matches AS (
      SELECT id AS "subjectId", "displayName", email, status, ${key} AS ordering
        ${withCreatedAt ? sql`, "createdAt"` : sql``}
      FROM members WHERE ${query ? search : sql`1 = 1`}
        AND ${status === "all" ? sql`1 = 1` : active}
    ), slice AS (
      SELECT * FROM matches ORDER BY ordering ${direction} NULLS LAST, "subjectId"
      LIMIT ${limit} OFFSET ${(page - 1) * limit}
    )
    SELECT counts.total, slice.* FROM (SELECT count(*) AS total FROM matches) counts
      LEFT JOIN slice ON 1 = 1 ORDER BY ordering ${direction} NULLS LAST, "subjectId"`.pipe(
      Effect.map((rows) => ({
        total: Number(rows[0]?.total),
        dates: withCreatedAt,
        users: rows
          .filter((row) => row.subjectId !== null)
          .map(({ subjectId, displayName, email, status, createdAt }) => ({
            subjectId,
            displayName,
            email,
            status,
            // PostgreSQL may return int8 as a string. Never coerce NULL to epoch zero.
            ...(createdAt == null ? {} : { createdAt: Number(createdAt) }),
          })),
      })),
      Effect.mapError(unavailable),
    )
  }

export const makeDirectory = <E, R>(
  requireSession: Effect.Effect<{ readonly subjectId: SubjectId }, E, R>,
  source: Users,
) => Directory.make({ requireSession, source, userSchema: Detail, searchSchema: Summary })
