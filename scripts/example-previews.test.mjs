import assert from "node:assert/strict"
import test from "node:test"
import { previewTargets, selectChanges } from "../infra/example-previews/index.mjs"

const apps = ["effectcn", "uicontext"]
const targets = previewTargets("pr-12", "sandbox")
const reports = apps.map((example) => ({ example, hash: "0123", deploy: true }))

test("one account label, canonical PR stages only; no main, arbitrary host or alias", () => {
  for (const stage of ["main", "private", "pr-0", "pr-01", "pr-1000000000000000", ["pr-1"]])
    assert.throws(() => previewTargets(stage, "sandbox"), /Invalid preview/)
  for (const label of ["", "-bad", "bad-", "x.y", "a/b", "a".repeat(64), undefined])
    assert.throws(() => previewTargets("pr-1", label), /Invalid preview/)
})

test("close inventory is independent of Nx and disjoint across variants and PRs", () => {
  assert.deepEqual(
    targets,
    apps.map((example) => ({
      example,
      stage: "pr-12",
      host: `pr-12-effect-auth-ui-${example}-main.sandbox.workers.dev`,
      storageKey: `example-${example}-pr-12`,
    })),
  )
  const all = [...targets, ...previewTargets("pr-999999999999999", "sandbox")]
  for (const field of ["host", "storageKey"])
    assert.equal(new Set(all.map((t) => t[field])).size, 4)
})

test("Nx reports select only changes, never supply destinations or executable inputs", () => {
  const first = { ...reports[0], deploy: false }
  assert.deepEqual(selectChanges(targets, [reports[1], first]), [{ ...targets[1], hash: "0123" }])
  assert.deepEqual(
    selectChanges(targets, reports),
    targets.map((t) => ({ ...t, hash: "0123" })),
  )
  for (const invalid of [
    [],
    [first],
    [first, first],
    [...reports, first],
    ...[
      { example: "other" },
      { deploy: "false" },
      { hash: 123 },
      { hash: "" },
      { host: "evil" },
    ].map((fields) => [{ ...first, ...fields }, reports[1]]),
  ])
    assert.throws(() => selectChanges(targets, invalid), /Invalid deployment-plan/)
})
