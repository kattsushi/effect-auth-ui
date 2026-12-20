import { postgres, runSql, type Database } from "../../../packages/core/test/database.ts"
import { databaseLayer } from "../src/server/auth.ts"

export const testDatabase = (filename: string): Database =>
  postgres() ?? databaseLayer({ filename })

export const seedAdmin = (database: Database, email: string) =>
  runSql(
    database,
    (sql) =>
      sql`INSERT INTO eau_global_admins SELECT id FROM members WHERE email = ${email} AND status = 'active'`,
  )
