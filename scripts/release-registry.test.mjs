import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { syncRegistry } from "./release-registry.mjs"

const old = "0.1.0-beta.1"
const next = "1.2.3-rc.2+build.001"
const names = ["core", "account", "admin", "organizations"]
const pin = (name, version = old) => `@effect-auth-ui/${name}@${version}`

async function fixture(t, source, { version = next, overrides = {} } = {}) {
  const root = await mkdtemp(join(tmpdir(), "release-registry-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const name of names) {
    const dir = join(root, "packages", name)
    await mkdir(dir, { recursive: true })
    const manifest = { name: `@effect-auth-ui/${name}`, version }
    if (name === "admin" || name === "organizations") {
      manifest.peerDependencies = { "@effect-auth-ui/core": version }
    }
    await writeFile(join(dir, "package.json"), JSON.stringify({ ...manifest, ...overrides[name] }))
  }
  const registry = join(root, "registry.json")
  await writeFile(registry, source)
  await utimes(registry, 1, 1)
  return { root, registry }
}

function catalog(version) {
  const deps = names.map((name) => pin(name, version))
  return (
    `{"items":[{}, { "dependencies" : ${JSON.stringify(deps)},\r\n` +
    `"registryDependencies":["${pin("core")}"], "nested":{"dependencies":["${pin("admin")}"]}},` +
    `{"dependencies":[ "effect@4.2.1", "${pin("core", version)}" ]}]}\r\n`
  )
}

test("updates only item dependency pins, counts repeats and skips an up-to-date write", async (t) => {
  const { root, registry } = await fixture(t, catalog(old))
  assert.equal(await syncRegistry(root), 5)
  assert.equal(await readFile(registry, "utf8"), catalog(next))
  await utimes(registry, 1, 1)
  assert.equal(await syncRegistry(root), 0)
  assert.equal((await stat(registry)).mtimeMs, 1000)
})

for (const [reason, options, last = pin("account"), first = pin("core")] of [
  ["different versions", { overrides: { account: { version: old } } }],
  ["incorrect package name", { overrides: { core: { name: "@effect-auth-ui/other" } } }],
  ["invalid release", { version: "01.0.0" }],
  [
    "stale admin peer",
    { overrides: { admin: { peerDependencies: { "@effect-auth-ui/core": old } } } },
  ],
  ["missing organizations peer", { overrides: { organizations: { peerDependencies: {} } } }],
  ["unknown package", {}, pin("unknown")],
  ["missing version", {}, "@effect-auth-ui/account"],
  ["range", {}, pin("account", "^1.2.3")],
  ["invalid prerelease", {}, pin("account", "1.2.3-01"), pin("core", "1.2.3-01")],
  ["mixed pins", {}, pin("account", next)],
]) {
  test(`rejects ${reason} before writing`, async (t) => {
    const source = JSON.stringify({ items: [{ dependencies: [first] }, { dependencies: [last] }] })
    const { root, registry } = await fixture(t, source, options)
    await assert.rejects(syncRegistry(root), /@effect-auth-ui/)
    assert.equal(await readFile(registry, "utf8"), source)
    assert.equal((await stat(registry)).mtimeMs, 1000)
  })
}
