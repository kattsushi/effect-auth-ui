import assert from "node:assert/strict"
import test from "node:test"
import { historyPages } from "../apps/docs/src/release-history.ts"

const beta = "0.1.0-beta.1"
const stable = "0.1.0"
const notes = (v) => `## ${v}\n\n### Features\n\n**Registry migration:** ${v}.\n`
const log = notes(stable) + "\n" + notes(beta)

test("local history preserves Nx order and migration instructions", () => {
  assert.deepEqual(historyPages(log), [
    { version: stable, body: notes(stable).split("\n\n").slice(1).join("\n\n").trim() },
    { version: beta, body: notes(beta).split("\n\n").slice(1).join("\n\n").trim() },
  ])
})

test("published history excludes prepared versions even before the first release", () => {
  assert.deepEqual(historyPages(log, "[]"), [])
  assert.deepEqual(historyPages(log, JSON.stringify([`v${beta}`])), historyPages(notes(beta)))
})

test("production history excludes prereleases", () => {
  assert.deepEqual(
    historyPages(log, JSON.stringify([`v${stable}`, `v${beta}`]), true),
    historyPages(notes(stable)),
  )
})
