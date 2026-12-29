import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

test("release is manual, serialized with Alchemy, protected and pinned", () => {
  const workflow = readFileSync(".github/workflows/release-empty-preview.yml", "utf8")
  assert.match(workflow, /on:\n  workflow_dispatch:\n    inputs:/)
  assert.match(workflow, /github.ref == 'refs\/heads\/master' && github.ref_protected/)
  assert.match(workflow, /github.run_attempt == 1/)
  assert.match(workflow, /group: alchemy-previews\n  queue: max/)
  assert.match(workflow, /environment: preview/)
  assert.match(workflow, /ref: \$\{\{ github.sha \}\}\n          persist-credentials: false/)
  assert.doesNotMatch(
    workflow,
    /cancel-in-progress: true|pull_request_target|download-artifact|: write/,
  )
  for (const line of workflow.split("\n").filter((line) => line.includes("uses:")))
    assert.match(line, /@[a-f0-9]{40}$/)
})

test("the operator head must still be the open same-repository #53 targeting master", async () => {
  const { current } = await import("./release-empty-preview.mjs")
  const repository = "org/repo"
  const repo = { full_name: repository }
  const head = "a".repeat(40)
  const input = { repository, head, pr: 53 }
  const live = {
    number: 53,
    state: "open",
    head: { repo, sha: head },
    base: { repo, ref: "master" },
  }
  assert.equal(current(input, live), true)
  for (const change of [
    { number: 54 },
    { state: "closed" },
    { head: { repo, sha: "b".repeat(40) } },
    { head: { sha: head } },
    { base: { repo, ref: "other" } },
    { base: { ref: "master" } },
  ])
    assert.equal(current(input, { ...live, ...change }), false)
})
