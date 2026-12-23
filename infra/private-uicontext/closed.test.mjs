import assert from "node:assert/strict"
import test from "node:test"
import worker from "./closed.js"

test("bootstrap denies pages, assets and API requests without bindings", async () => {
  for (const [method, path] of [
    ["GET", "/"],
    ["GET", "/assets/main.js"],
    ["POST", "/auth/register"],
    ["OPTIONS", "/auth/getSession"],
  ]) {
    const response = await worker.fetch(new Request(`https://example.test${path}`, { method }))
    assert.equal(response.status, 403)
    assert.equal(await response.text(), "")
    assert.deepEqual([...response.headers], [["cache-control", "no-store"]])
  }
})
