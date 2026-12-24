import assert from "node:assert/strict"
import test from "node:test"
import { previewTargets } from "../infra/example-previews/index.mjs"

const targets = previewTargets("pr-12", "sandbox")
const reports = targets.map(({ example }) => ({ example, deploy: true, hash: "a" }))
const run = async (driver, changes = reports) => {
  const { prepare } = await import("../infra/example-previews/lifecycle.mjs")
  return prepare("pr-12", "sandbox", changes, driver)
}
function fixture() {
  const events = []
  const current = new Map()
  const driver = {
    async protection(t) {
      return {
        workerId: `id:${t.parent}`,
        destination: { type: "preview_worker", worker_id: `id:${t.parent}` },
        audience: "aud",
        verified: true,
      }
    },
    async isolated() {
      return true
    },
    async find(t) {
      return current.get(t.host)
    },
    async createOnly(t) {
      events.push(["create", t.host])
      assert.equal(t.runWorkerFirst, true)
      assert.equal(t.storage, "sqlite")
      assert.equal(t.audience, "aud")
      const item = {
        host: t.host,
        workerId: `id:${t.parent}`,
        previewId: "id-" + t.example,
        namespaceId: "db-" + t.example,
      }
      current.set(t.host, item)
      return item
    },
    async removeById(id) {
      events.push(["delete", id.previewId])
      current.delete(id.host)
    },
    async namespaceExists(id) {
      return [...current.values()].some((x) => x.namespaceId === id)
    },
  }
  return { driver, current, events }
}
test("both parents must be protected before either creation", async () => {
  for (const patch of [
    { verified: false },
    { audience: "" },
    { destination: { type: "all_workers" } },
    { destination: { type: "preview_worker", worker_id: "foreign" } },
  ]) {
    const { driver, events } = fixture()
    const check = driver.protection
    driver.protection = async (t) => ({
      ...(await check(t)),
      ...(t.example === "uicontext" ? patch : {}),
    })
    await assert.rejects(run(driver), /Unverified/)
    assert.deepEqual(events, [])
  }
})
test("only selected previews are created and their ownership is immutable", async () => {
  const { driver, events } = fixture()
  const owned = await run(driver, [reports[0], { ...reports[1], deploy: false }])
  assert.deepEqual(events, [["create", targets[0].host]])
  assert.equal(owned.length, 1)
  assert.ok(Object.isFrozen(owned[0]) && Object.isFrozen(owned))
  await assert.rejects(run(driver), /Unowned/)
  assert.equal(events.length, 1)
})
test("a shared namespace is never accepted", async () => {
  const { driver, current } = fixture()
  driver.isolated = async () => false
  await assert.rejects(run(driver), /Namespace/)
  assert.equal(current.size, 0)
})
test("a second creation failure removes only new resources", async () => {
  const { driver, current, events } = fixture()
  const create = driver.createOnly
  driver.createOnly = (t) => {
    if (t.example === "uicontext") throw Error("failed")
    return create(t)
  }
  await assert.rejects(run(driver), /failed/)
  assert.deepEqual(events, [
    ["create", targets[0].host],
    ["delete", "id-effectcn"],
  ])
  assert.equal(current.size, 0)
})
test("close checks identity before deletion and verifies storage disappearance on retry", async () => {
  const { driver, current, events } = fixture()
  const owned = await run(driver)
  const { close } = await import("../infra/example-previews/lifecycle.mjs")
  const clean = () => close("pr-12", "sandbox", owned, driver)
  current.set(owned[1].host, { ...owned[1], previewId: "foreign" })
  await assert.rejects(clean(), /Unowned/)
  assert.equal(events.length, 2)
  current.set(owned[1].host, owned[1])
  driver.namespaceExists = async () => true
  await assert.rejects(clean(), /Cleanup/)
  assert.equal(current.size, 0)
  driver.namespaceExists = async () => false
  await clean()
  assert.deepEqual(events.slice(2), [
    ["delete", "id-effectcn"],
    ["delete", "id-uicontext"],
  ])
})
