import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempDisposableSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const command = fileURLToPath(new URL("./bootstrap-admin.mjs", import.meta.url))
const usage =
  "Usage: node scripts/bootstrap-admin.mjs <playground|example-uicontext|example-effectcn> <subject-id>\n"
void test("bootstrap is local, explicit, active-only and cannot add a second administrator", () => {
  using temp = mkdtempDisposableSync(join(tmpdir(), "admin-bootstrap-"))
  const dir = join(temp.path, "apps/playground/.data")
  mkdirSync(dir, { recursive: true })
  using db = new DatabaseSync(join(dir, "accounts.sqlite"))
  db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY, status TEXT);
 INSERT INTO members VALUES ('first','active'),('second','active'),('disabled','inactive');
 CREATE TABLE eau_admin_guard(id INTEGER PRIMARY KEY, version INTEGER);
 CREATE TABLE eau_global_admins(subject_id TEXT PRIMARY KEY);`)
  const run = (args, status, stdout, stderr) => {
    const result = spawnSync(process.execPath, [command, ...args], {
      cwd: temp.path,
      encoding: "utf8",
    })
    assert.deepEqual([result.status, result.stdout, result.stderr], [status, stdout, stderr])
  }
  const denied =
    "Bootstrap refused. Check the local database, active subject and existing assignments.\n"
  run(["--help"], 0, usage, "")
  run(["../outside", "first"], 2, "", usage)
  run(["playground", "first"], 1, "", denied)
  db.exec("INSERT INTO eau_admin_guard VALUES (1,0)")
  for (const id of ["missing", "disabled"]) run(["playground", id], 1, "", denied)
  const state = () => [
    db.prepare("SELECT version FROM eau_admin_guard").get().version,
    db
      .prepare("SELECT subject_id FROM eau_global_admins")
      .all()
      .map((row) => row.subject_id),
  ]
  assert.deepEqual(state(), [0, []])
  run(["playground", "first"], 0, "First local administrator provisioned.\n", "")
  run(["playground", "second"], 1, "", denied)
  assert.deepEqual(state(), [1, ["first"]])
})
