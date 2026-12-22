import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"

const origin = "https://example.test"

async function checkHandler({ handler, dispose }) {
  try {
    const session = await handler(new Request(`${origin}/auth/requireSession`))
    assert.equal(session.status, 400)
    const rejected = await handler(
      new Request(`${origin}/auth/passwordSignIn`, {
        method: "POST",
        headers: { Origin: "https://foreign.invalid" },
      }),
    )
    assert.equal(rejected.status, 403)
  } finally {
    await dispose()
  }
}

for (const variant of ["effectcn", "uicontext"]) {
  const root = new URL(`../apps/example-${variant}/`, import.meta.url)
  const require = createRequire(new URL("package.json", root))

  test(`${variant}: Node API accepts a SQLite filename`, async () => {
    const { api } = await import(new URL("src/backend/api.ts", root))
    await checkHandler(api(origin, ":memory:"))
  })

  test(`${variant}: portable API uses the supplied SQL layer and accepts stable keys`, async () => {
    const { portableApi } = await import(new URL("src/backend/portable.ts", root))
    const { SqliteClient } = require("@effect/sql-sqlite-node")
    const Effect = require("effect/Effect")
    const Layer = require("effect/Layer")
    const Redacted = require("effect/Redacted")
    let acquisitions = 0
    const database = SqliteClient.layer({ filename: ":memory:" }).pipe(
      Layer.tap(() => Effect.sync(() => acquisitions++)),
    )
    await checkHandler(
      portableApi(origin, database, {
        binding: Redacted.make("b".repeat(43)),
        proof: Redacted.make("p".repeat(43)),
      }),
    )
    assert.equal(acquisitions, 1)
  })
}
