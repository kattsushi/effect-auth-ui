import { execFileSync } from "node:child_process"
import { lstatSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, isAbsolute, join } from "node:path"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as SqlClient from "effect/sql/SqlClient"
import type * as SqlError from "effect/sql/SqlError"

export type Database = Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>

// Seed fixtures through a separate connection to the same test database.
export const runSql = <A>(
  database: Database,
  query: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError>,
) => Effect.runPromise(SqlClient.SqlClient.pipe(Effect.flatMap(query), Effect.provide(database)))

// Opt in only with a private disposable cluster. Each test gets a fresh database;
// reopening the same layer exercises persistence across handler lifetimes.
export function postgres(): Database | undefined {
  const directory = process.env["EAU_TEST_PG_SOCKET_DIR"]
  const driver = process.env["EAU_TEST_PG_DRIVER_DIR"]
  if (directory === undefined && driver === undefined) return undefined
  if (!directory || !driver || !isAbsolute(directory) || !isAbsolute(driver)) {
    throw new Error("Expected absolute paths to a private PostgreSQL socket and driver directory")
  }
  const info = lstatSync(directory)
  const path = join(directory, ".s.PGSQL.55867")
  if (
    !/^eau-sql-[a-zA-Z0-9]+$/.test(basename(directory)) ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0 ||
    !lstatSync(path).isSocket()
  ) {
    throw new Error("Expected a private disposable PostgreSQL cluster")
  }
  const pg: {
    layer: (options: { path: string; database: string; username: string }) => Database
  } = createRequire(join(driver, "package.json"))("@effect/sql-pg/PgClient")
  const database = "test_" + crypto.randomUUID().replaceAll("-", "")
  execFileSync("createdb", ["-w", "-h", directory, "-p", "55867", "-U", "parity", database], {
    env: { PATH: process.env["PATH"], PGPASSFILE: join(directory, "unused") },
  })
  return pg.layer({ path, database, username: "parity" })
}
