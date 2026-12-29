import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

for (const script of ["release-empty-preview", "confirm-uicontext-preview"])
  test(`${script} is manual, serialized with Alchemy, protected and pinned`, () => {
    const workflow = readFileSync(`.github/workflows/${script}.yml`, "utf8")
    if (script === "release-empty-preview")
      assert.match(workflow, /on:\n  workflow_dispatch:\n    inputs:/)
    else {
      assert.match(workflow, /on:\n  workflow_dispatch:\n\npermissions:/)
      assert.doesNotMatch(workflow, /inputs|PREVIEW_ID|PR_HEAD/)
      assert.match(workflow, /node scripts\/confirm-uicontext-preview.mjs >\/dev\/null 2>&1/)
      assert.match(
        readFileSync(`scripts/${script}.mjs`, "utf8"),
        /24c5bc7a60468606e30dc600bc85cfcfc1540b4c9031b3053d0a5cf9f2749536/,
      )
    }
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
  const confirm = { ...input, action: "confirm" }
  assert.equal(current(confirm, { ...live, draft: true }), true)
  assert.equal(current(confirm, { ...live, draft: false }), false)
  assert.equal(current(confirm, live), false)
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
