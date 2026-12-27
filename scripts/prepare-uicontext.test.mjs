import assert from "node:assert/strict"
import * as fs from "node:fs"
import { prepareUiContext, selectUiContext } from "./prepare-uicontext.mjs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const repo = { full_name: "example/ui" }
const sha = "a".repeat(40)
const pr = { number: 42, state: "open", head: { repo, sha }, base: { repo, ref: "master" } }
const success = { status: "completed", conclusion: "success" }
const run = {
  id: 7,
  run_attempt: 2,
  name: "CI",
  path: ".github/workflows/ci.yml",
  event: "pull_request",
  head_repository: repo,
  head_sha: sha,
  pull_requests: [pr],
  ...success,
}
const build = { name: "Build changed UiContext browser assets", ...success }
const upload = { name: "Retain UiContext browser assets", ...success }
const job = {
  name: "workspace",
  run_id: 7,
  run_attempt: 1,
  head_sha: sha,
  ...success,
  steps: [build, upload],
}
const artifact = {
  id: 21,
  name: "uicontext-static-1",
  expired: false,
  digest: `sha256:${"b".repeat(64)}`,
  workflow_run: { id: 7, head_sha: sha },
}

function select(input = {}, requests = []) {
  const { event = run, live = run, pull = pr, jobs = [job], artifacts = [artifact] } = input
  const responses = {
    "pulls/42": [pull],
    "actions/runs/7": [live],
    "actions/runs/7/jobs?filter=all&per_page=100": [{ jobs }],
    "actions/runs/7/artifacts?name=uicontext-static-1": [{ artifacts }],
    "actions/runs/7/artifacts?name=uicontext-static-2": [{ artifacts }],
  }
  return selectUiContext(event, repo.full_name, (path) => {
    requests.push(path)
    assert.ok(Object.hasOwn(responses, path), path)
    return responses[path]
  })
}

test("verify-only rerun keeps the workspace attempt; a newer workspace supersedes it", () => {
  assert.equal(select(), 21)
  const newer = { ...job, run_attempt: 2 }
  assert.equal(
    select({
      jobs: [newer, job],
      artifacts: [{ ...artifact, name: "uicontext-static-2", id: 22 }],
    }),
    22,
  )
  assert.equal(
    select({
      jobs: [job, { ...newer, steps: [build, { ...upload, conclusion: "skipped" }] }],
      artifacts: [],
    }),
    undefined,
  )
})

test("a successful build with skipped retention makes no artifact request (#47)", () => {
  const requests = []
  const jobs = [{ ...job, run_attempt: 2, steps: [build, { ...upload, conclusion: "skipped" }] }]
  assert.equal(select({ jobs }, requests), undefined)
  assert.deepEqual(requests, [
    "pulls/42",
    "actions/runs/7",
    "actions/runs/7/jobs?filter=all&per_page=100",
  ])
})

test("ignore unrelated CI, stale attempts and changed PR identity", () => {
  for (const change of [
    { event: "push" },
    { path: "other" },
    { head_repository: null },
    { conclusion: "failure" },
    { pull_requests: [pr, pr] },
    { head_sha: "b".repeat(40) },
  ])
    assert.equal(select({ event: { ...run, ...change } }), undefined)
  assert.equal(select({ live: { ...run, run_attempt: 3 } }), undefined)
  for (const change of [
    { state: "closed" },
    { head: { repo, sha: "new" } },
    { head: { repo: null, sha } },
    { base: { repo, ref: "other" } },
    { base: { repo: null, ref: "master" } },
  ])
    assert.equal(select({ pull: { ...pr, ...change } }), undefined)
})

test("never fall back to older assets or accept ambiguous or incomplete provenance", () => {
  for (const jobs of [
    [],
    [job, job],
    ...[
      { run_id: 8 },
      { head_sha: "other" },
      { run_attempt: 3 },
      { conclusion: "failure" },
      { steps: [build] },
      { steps: [build, { ...upload, conclusion: "failure" }] },
      { steps: [{ ...build, conclusion: "failure" }, upload] },
    ].map((change) => [{ ...job, ...change }]),
  ])
    assert.throws(() => select({ jobs }), /Invalid workspace/)
  for (const artifacts of [
    [],
    [artifact, artifact],
    ...[
      { id: null },
      { digest: null },
      { digest: "sha256:bad" },
      { expired: true },
      { name: "uicontext-static-2" },
      { workflow_run: { id: 8, head_sha: sha } },
      { workflow_run: { id: 7, head_sha: "other" } },
    ].map((change) => [{ ...artifact, ...change }]),
  ])
    assert.throws(() => select({ artifacts }), /Invalid artifact/)
})

const entry = `<script type='module' src='/assets/index-a.js'></script>`
function fixture(t, html) {
  const root = fs.mkdtempSync(join(tmpdir(), "ui-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = join(root, "input")
  fs.mkdirSync(join(dir, "assets"), { recursive: true })
  const files = ["LICENSE", "THIRD_PARTY_NOTICES.txt", "assets/index-a.js", "assets/index-b.css"]
  for (const name of files) fs.writeFileSync(join(dir, name), "throw Error()")
  fs.writeFileSync(join(dir, "index.html"), html)
  return { root, dir }
}

test("stage only static bytes and the trusted challenge; comments are not references", (t) => {
  const html = `${entry}<link href='/assets/index-b.css'><!-- <script src="/assets/missing.js"></script> -->`
  const { root, dir } = fixture(t, html)
  const out = prepareUiContext(dir, root)
  assert.notEqual(out, dir)
  assert.deepEqual(fs.readdirSync(out).sort(), [...fs.readdirSync(dir), "demo-challenge.js"].sort())
  assert.equal(fs.readFileSync(join(out, "index.html"), "utf8"), html)
  assert.deepEqual(
    fs.readFileSync(join(out, "demo-challenge.js")),
    fs.readFileSync(new URL("../infra/workers/demo-challenge.js", import.meta.url)),
  )
})

test("reject missing parsed references, inert entries, backend files and links before staging", (t) => {
  for (const html of [
    `${entry}<link href='/assets/missing.css'>`,
    `${entry}<script src=assets/missing.js></script>`,
    `<!--${entry}-->`,
    `<script type='application/json' src='/assets/index-a.js'></script>`,
  ]) {
    const { root, dir } = fixture(t, html)
    assert.throws(() => prepareUiContext(dir, root), /Invalid/)
    assert.deepEqual(fs.readdirSync(root), ["input"])
  }
  const extra = ["demo-challenge.js", "worker.js", "assets/server.js", "assets/spanish-s.js"]
  for (const name of extra) {
    const { root, dir } = fixture(t, entry)
    if (name.includes("spanish")) fs.symlinkSync("../LICENSE", join(dir, name))
    else fs.writeFileSync(join(dir, name), "bad")
    assert.throws(() => prepareUiContext(dir, root), /Invalid/)
    assert.deepEqual(fs.readdirSync(root), ["input"])
  }
})
