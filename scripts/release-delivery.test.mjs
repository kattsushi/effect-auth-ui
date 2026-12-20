import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"

const version = "0.1.0-beta.1"
const sha = "a".repeat(40)
const ci = {
  name: "CI",
  path: ".github/workflows/ci.yml",
  event: "push",
  head_branch: "master",
  head_sha: sha,
  head_repository: { full_name: "org/ui" },
  status: "completed",
  conclusion: "success",
  id: 7,
  run_number: 42,
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "delivery-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test("only a successful master push can supply an automatic or manual release", (t) => {
  const cwd = fixture(t)
  const run = (change, manual = false) => {
    writeFileSync(
      join(cwd, "event"),
      JSON.stringify(
        manual ? { inputs: { version, run_id: "7" } } : { workflow_run: { ...ci, ...change } },
      ),
    )
    writeFileSync(join(cwd, "run"), JSON.stringify({ ...ci, ...change }))
    const r = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-c", `gh(){ jq . run; }; source "$SELECT"`],
      {
        cwd,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          SELECT: resolve("scripts/release-select.sh"),
          GITHUB_EVENT_PATH: "event",
          GITHUB_REPOSITORY: "org/ui",
          GITHUB_SHA: sha,
          GITHUB_EVENT_NAME: manual ? "workflow_dispatch" : "workflow_run",
        },
      },
    )
    return [r.status, r.stdout, r.stderr]
  }
  for (const manual of [false, true]) {
    assert.deepEqual(run({}, manual), [
      0,
      `sha=${sha}\nnumber=42\nchannel=${manual ? "beta" : "unstable"}\n`,
      "",
    ])
    for (const change of [
      { event: "pull_request" },
      { head_branch: "other" },
      { path: "wrong" },
      { head_repository: null },
      { conclusion: "failure" },
      { status: "waiting" },
    ])
      assert.deepEqual(run(change, manual), [1, "", ""])
  }
  assert.deepEqual(run({ head_sha: "b".repeat(40) }, true), [1, "", ""])
})

test("published snapshots are restored under the matching version only", (t) => {
  const cwd = fixture(t)
  mkdirSync(join(cwd, "snapshot"))
  writeFileSync(join(cwd, "snapshot", "index.html"), "old")
  const script = resolve("scripts/release-archive.py")
  const run = (...args) => spawnSync("python3", [script, ...args], { cwd, encoding: "utf8" })
  assert.equal(run("pack", version, "snapshot", "site.zip").status, 0)
  assert.notEqual(run("restore", "0.1.0-beta.2", "site.zip", "wrong").status, 0)
  assert.equal(run("restore", version, "site.zip", "versions").status, 0)
  assert.equal(readFileSync(join(cwd, "versions", version, "index.html"), "utf8"), "old")
  assert.notEqual(run("restore", version, "site.zip", "versions").status, 0)
})

test("only opt-in release jobs may publish with explicit dist-tags; only manual beta can write GitHub", () => {
  const flow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8")
  assert.match(flow, /vars.RELEASE_ENABLED == 'true'/)
  assert.match(flow, /github.ref == 'refs\/heads\/master'/)
  assert.match(flow, /queue: max/)
  assert.equal(flow.match(/contents: write/g)?.length, 1)
  assert.equal(flow.match(/id-token: write/g)?.length, 1)
  assert.match(flow, /if: github.event_name == 'workflow_dispatch'/)
  assert.match(flow, /--prerelease --latest=false/)
  assert.doesNotMatch(flow, /secrets\.|pull_request_target|npm_config_token|--force/)
})
