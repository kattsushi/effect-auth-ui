import { realpathSync } from "node:fs"
import { resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"

const targets = ["playground", "example-uicontext", "example-effectcn"]
const usage = `Usage: node scripts/bootstrap-admin.mjs <${targets.join("|")}> <subject-id>`
const [app, id, ...rest] = process.argv.slice(2)

// Run from the workspace root with the local demo stopped. Never accept an email or a database path.
function provision() {
  const filename = resolve("apps", app, ".data", "accounts.sqlite")
  if (realpathSync(filename) !== filename) return false
  using db = new DatabaseSync(filename)
  db.exec("BEGIN IMMEDIATE")
  const guard = db.prepare("UPDATE eau_admin_guard SET version = 1 - version WHERE id = 1").run()
  if (guard.changes !== 1) return false
  const added = db
    .prepare(`INSERT INTO eau_global_admins (subject_id)
    SELECT id FROM members WHERE id = ? AND status = 'active'
    AND NOT EXISTS (SELECT 1 FROM eau_global_admins)`)
    .run(id)
  if (added.changes !== 1) return false
  db.exec("COMMIT")
  return true
}

if (app === "--help" && id === undefined) console.log(usage)
else if (!targets.includes(app) || !id?.trim() || rest.length) {
  console.error(usage)
  process.exitCode = 2
} else {
  let granted = false
  try {
    granted = provision()
  } catch {
    /* Do not print database details. */
  }
  if (granted) console.log("First local administrator provisioned.")
  else {
    console.error(
      "Bootstrap refused. Check the local database, active subject and existing assignments.",
    )
    process.exitCode = 1
  }
}
