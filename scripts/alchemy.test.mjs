import assert from "node:assert/strict"
import test from "node:test"
import { destination } from "../alchemy.run.ts"

test("only main and prod have permanent Worker names", () => {
  assert.deepEqual(destination("main"), { name: "effect-auth-ui-main" })
  assert.deepEqual(destination("prod"), { name: "effect-auth-ui-prod" })
  for (const stage of ["", "master", "live", "pr-0", "pr-02", "pr-2/prod"])
    assert.throws(() => destination(stage), /Invalid stage/)
})

test("PRs are native previews of main, not separate named Workers", () => {
  assert.deepEqual(destination("pr-42"), { preview: { of: "effect-auth-ui-main", name: "pr-42" } })
})
