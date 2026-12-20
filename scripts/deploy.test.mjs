import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const workflow = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8")
const repository = "example/ui"
const repo = { full_name: repository }
const base = { repo, ref: "master" }
const head = { repo, sha: "abc" }
const pr = { number: 42, state: "open", base, head }
const run = {
  id: 7,
  run_attempt: 2,
  name: "CI",
  path: ".github/workflows/ci.yml",
  status: "completed",
  conclusion: "success",
  head_repository: repo,
  head_sha: head.sha,
  event: "push",
  head_branch: "master",
}
const preview = { ...run, event: "pull_request", pull_requests: [pr] }
const close = { ...pr, state: "closed" }
const delivery = {
  ...run,
  name: "Release",
  path: ".github/workflows/release.yml",
  event: "workflow_run",
}

// Exercise the actual workflow commands with fixture-only GitHub responses.
function select(t, event, live = {}) {
  const dir = mkdtempSync(join(tmpdir(), "eau-stage-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const trigger = event.inputs
    ? "workflow_dispatch"
    : event.pull_request
      ? "pull_request_target"
      : "workflow_run"
  writeFileSync(join(dir, "event"), JSON.stringify(event))
  writeFileSync(join(dir, "output"), "")
  writeFileSync(
    join(dir, "responses"),
    JSON.stringify({
      "pulls/42": pr,
      "commits/master": { sha: "abc" },
      ...live,
    }),
  )
  const block = workflow.match(/- id: select\n[\s\S]*?run: \|\n((?:          .*\n)+)/)[1]
  const result = spawnSync(
    "bash",
    [
      "--noprofile",
      "--norc",
      "-euo",
      "pipefail",
      "-c",
      `gh() { jq -e --arg path "\${2#repos/example/ui/}" '.[$path]' responses; }\n${block}`,
    ],
    {
      cwd: dir,
      encoding: "utf8",
      env: {
        HOME: dir,
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: repository,
        GITHUB_EVENT_NAME: trigger,
        GITHUB_EVENT_PATH: "event",
        GITHUB_OUTPUT: "output",
      },
    },
  )
  return {
    status: result.status,
    output: readFileSync(join(dir, "output"), "utf8"),
    error: result.stderr,
  }
}
const allow = (output) => ({ status: 0, output, error: "" })
const skip = allow("")

test("current master and same-repository open PRs select the matching CI artifact", (t) => {
  assert.deepEqual(select(t, { workflow_run: run }), skip)
  assert.deepEqual(select(t, { workflow_run: delivery }), allow("stage=main\nrun=7\nattempt=2\n"))
  assert.deepEqual(select(t, { workflow_run: preview }), allow("stage=pr-42\nrun=7\nattempt=2\n"))
  for (const change of [
    { head_branch: "other" },
    { head_repository: null },
    { head_sha: "old" },
    { status: "queued" },
    { conclusion: "failure" },
    { event: "push" },
    { path: "other" },
    { name: "Other" },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...delivery, ...change } }), skip)
  for (const change of [
    { pull_requests: [] },
    { pull_requests: [pr, pr] },
    { head_sha: "old" },
    { pull_requests: [{ ...pr, number: "prod" }] },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...preview, ...change } }), skip)
  for (const pull of [
    close,
    { ...pr, base: { ...base, ref: "other" } },
    { ...pr, head: { ...head, sha: "new" } },
    { ...pr, head: { ...head, repo: { full_name: "fork/ui" } } },
  ])
    assert.deepEqual(select(t, { workflow_run: preview }, { "pulls/42": pull }), skip)
})

test("only a still-closed matching PR can be destroyed, even after retargeting", (t) => {
  for (const ref of ["master", "maintenance"]) {
    const pull = { ...close, base: { ...base, ref } }
    const event = { action: "closed", pull_request: pull }
    assert.deepEqual(select(t, event, { "pulls/42": pull }), allow("stage=pr-42\n"))
    assert.deepEqual(select(t, event), skip)
    assert.deepEqual(
      select(t, event, { "pulls/42": { ...pull, head: { ...head, sha: "new" } } }),
      skip,
    )
  }
})

test("only the successful manual release workflow can supply a production site", (t) => {
  const official = { ...delivery, event: "workflow_dispatch" }
  assert.deepEqual(select(t, { workflow_run: official }), allow("stage=prod\nrun=7\nattempt=2\n"))
  for (const change of [
    { name: "CI" },
    { path: run.path },
    { head_repository: null },
    { head_branch: "other" },
    { conclusion: "failure" },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...official, ...change } }), skip)
  assert.deepEqual(select(t, { workflow_run: { ...run, event: "workflow_dispatch" } }), skip)
})

test("trusted delivery is opt-in, read-only and serializes cleanup with updates", () => {
  for (const pattern of [
    /pull_request_target:\s+types: \[closed\]/,
    /vars.ALCHEMY_ENABLED == 'true'/,
    /ref: refs\/heads\/master/,
    /cancel-in-progress: false/,
    /actions\/download-artifact@[a-f0-9]{40}/,
    /run-id: \$\{\{ steps.select.outputs.run \}\}/,
  ])
    assert.match(workflow, pattern)
  assert.doesNotMatch(workflow, /github.event.pull_request.head.ref|: write|cache: pnpm/)
})

test("a later master merge must not cancel an approved beta or redeploy stale main", (t) => {
  const later = { "commits/master": { sha: "later" } }
  assert.deepEqual(select(t, { workflow_run: delivery }, later), skip)
  const official = { ...delivery, event: "workflow_dispatch" }
  assert.deepEqual(select(t, { workflow_run: official }, later), allow("stage=prod\nrun=7\nattempt=2\n"))
})
