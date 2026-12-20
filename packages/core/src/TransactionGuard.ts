import * as Effect from "effect/Effect"
import * as SqlClient from "effect/sql/SqlClient"

// All setup paths take the same transaction-scoped lock before any DDL.
// PostgreSQL's IF NOT EXISTS alone cannot prevent concurrent catalog conflicts.
const schemaLock = (sql: SqlClient.SqlClient) =>
  sql`SELECT pg_advisory_xact_lock(hashtext('effect-auth-ui'), hashtext('eau_admin_guard'))`

/** Serialize PostgreSQL schema setup without installing any feature tables. */
export const withSchemaLock = <A, E, R>(setup: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return yield* sql.onDialectOrElse({
      pg: () => sql.withTransaction(Effect.andThen(schemaLock(sql), setup)),
      orElse: () => setup,
    })
  })

// Preserve the original table name for databases initialized before the package split.
export const initialize = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    yield* sql.onDialectOrElse({
      pg: () => schemaLock(sql),
      orElse: () => Effect.void,
    })
    yield* sql`CREATE TABLE IF NOT EXISTS eau_admin_guard (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)`
    yield* sql`INSERT INTO eau_admin_guard (id,version) VALUES (1,0) ON CONFLICT (id) DO NOTHING`
  })

/** Call inside the same transaction as the protected reads and writes. */
export const acquire = (sql: SqlClient.SqlClient) =>
  sql`UPDATE eau_admin_guard SET version = 1 - version WHERE id = 1 RETURNING id`.pipe(
    Effect.map((rows) => rows.length === 1),
  )
