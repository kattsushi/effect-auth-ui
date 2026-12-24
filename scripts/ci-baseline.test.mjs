import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"

const repo = { full_name: "owner/project" }
const success = { status: "completed", conclusion: "success" }
const run = {
  ...success,
  name: "CI",
  path: ".github/workflows/ci.yml",
  repository: repo,
  head_repository: repo,
  event: "push",
  head_branch: "master",
  head_sha: "a".repeat(40),
  id: 42,
  run_attempt: 2,
  run_number: 5,
}

function job(name, ...steps) {
  return {
    ...success,
    name,
    run_id: run.id,
    run_attempt: run.run_attempt,
    head_sha: run.head_sha,
    steps: steps.map((name) => ({ ...success, name })),
  }
}

const jobs = [
  job("plan", "Select verification scope"),
  job("workspace", "Check full workspace with Nx"),
  job("packages", "Test packed npm consumers"),
  job("browser", "Install external shadcn consumers", "Run browser journeys"),
  job("verify", "Verify planned jobs"),
]
const later = { ...run, id: 43, run_number: 6, head_sha: "b".repeat(40) }
const selective = structuredClone(jobs).map((lane) => ({
  ...lane,
  run_id: later.id,
  head_sha: later.head_sha,
}))
selective[3].steps[0].conclusion = "skipped"

function baseline(runs, lanes, env = {}) {
  const result = spawnSync(
    "bash",
    [
      "-c",
      `
      gh() {
        case "$*" in
          "api repos/owner/project/actions/workflows/ci.yml/runs?branch=master&event=push&status=success&per_page=10") echo "$RUNS" ;;
          "api repos/owner/project/actions/runs/42/attempts/2/jobs") echo "$JOBS" ;;
          "api repos/owner/project/actions/runs/43/attempts/2/jobs") echo "$SELECTIVE" ;;
          *) return 1 ;;
        esac
      }
      git() { [[ $* == 'merge-base --is-ancestor ${run.head_sha} HEAD' ]] && return "$ANCESTOR"; }
      source scripts/ci-baseline.sh
      `,
    ],
    {
      encoding: "utf8",
      env: {
        GITHUB_RUN_NUMBER: "7",
        GITHUB_REPOSITORY: repo.full_name,
        ANCESTOR: "0",
        RUNS: JSON.stringify({ workflow_runs: runs }),
        JOBS: JSON.stringify({ total_count: lanes.length, jobs: lanes }),
        SELECTIVE: JSON.stringify({ total_count: selective.length, jobs: selective }),
        ...env,
      },
    },
  )
  return [result.status, result.stdout, result.stderr]
}

test("master uses an earlier full verification, not a selective browser job or a later run", () => {
  const runs = [run, later, { ...run, id: 44, run_number: 8 }]
  assert.deepEqual(baseline(runs, jobs), [0, `base=${run.head_sha}\n`, ""])
})

const fallback = [0, "", ""]
test("untrusted, missing or ambiguous master metadata and unrelated history force full checks", () => {
  for (const patch of [
    { name: "Release" },
    { path: ".github/workflows/other.yml" },
    { head_repository: {} },
    { repository: {} },
    { event: "pull_request" },
    { head_branch: "other" },
    { head_sha: "HEAD~1" },
    { status: "queued" },
    { conclusion: "failure" },
    { run_number: 7 },
    { run_number: null },
    { id: 99 },
  ]) {
    assert.deepEqual(baseline([{ ...run, ...patch }], jobs), fallback)
  }
  assert.deepEqual(baseline([], jobs), fallback)
  assert.deepEqual(baseline([run, run], jobs), fallback)
  assert.deepEqual(baseline([run], jobs, { ANCESTOR: "1" }), fallback)
  assert.deepEqual(baseline([run], jobs, { JOBS: "{}" }), fallback)
})

test("all five jobs and every consumer step must have succeeded on the same attempt", () => {
  for (const patch of [
    { name: "other" },
    { run_id: 43 },
    { run_attempt: 1 },
    { head_sha: "b".repeat(40) },
    { status: "queued" },
    { conclusion: "skipped" },
    { steps: [] },
  ]) {
    const modified = [...jobs.slice(0, -1), { ...jobs.at(-1), ...patch }]
    assert.deepEqual(baseline([run], modified), fallback)
  }
  for (const [index, lane] of jobs.entries()) {
    for (const step of lane.steps.keys()) {
      const partial = structuredClone(jobs)
      partial[index].steps[step].conclusion = "skipped"
      assert.deepEqual(baseline([run], partial), fallback)
    }
  }
  assert.deepEqual(baseline([run], jobs.slice(1)), fallback)
  assert.deepEqual(baseline([run], [...jobs, jobs[0]]), fallback)
})
