import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import test from "node:test"

const root = resolve(import.meta.dirname, "..")
const read = (file) => readFile(join(root, file), "utf8")
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" })

test("release preview keeps the initial beta and never changes tracked files, plans or tags", async () => {
  const directory = join(root, ".nx/version-plans")
  const plans = existsSync(directory)
    ? (await readdir(directory)).filter((p) => p.endsWith(".md"))
    : []
  const before = () => [
    git("diff", "HEAD", "--raw", "--no-abbrev"),
    git("status", "--porcelain"),
    git("tag", "--list"),
  ]
  const baseline = before()
  const output = execFileSync(process.execPath, ["scripts/release.mjs"], {
    cwd: root,
    encoding: "utf8",
    timeout: 90000,
  })
  assert.deepEqual(before(), baseline)
  if (!plans.length) return assert.match(output, /No pending version plans/)
  if (plans.includes("initial.md")) {
    const { version } = JSON.parse(await read("packages/core/package.json"))
    assert.ok(output.includes(`## ${version}`))
    assert.match(output, /Registry migration/)
  }
  assert.match(output, /Preview only/)
})
