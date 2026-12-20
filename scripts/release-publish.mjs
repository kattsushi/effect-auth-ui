// No package lifecycle runs in the OIDC job. Only exact prebuilt tarballs are accepted.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const [directory, channel, version] = process.argv.slice(2)
const registry = "https://registry.npmjs.org/"
const beta = /^\d+\.\d+\.\d+-beta\.\d+$/
const dev = /^\d+\.\d+\.\d+-beta\.\d+\.dev\.([1-9]\d*)$/
assert.ok(
  (channel === "beta" && beta.test(version)) || (channel === "unstable" && dev.test(version)),
)
assert.equal(process.env.GITHUB_ACTIONS, "true")
assert.equal(process.env.GITHUB_REF, "refs/heads/master")
assert.equal(
  process.env.GITHUB_EVENT_NAME,
  channel === "beta" ? "workflow_dispatch" : "workflow_run",
)

async function metadata(name) {
  const response = await fetch(registry + name.replace("/", "%2f"), { redirect: "error" })
  if (response.status === 404) return { versions: {}, "dist-tags": {} }
  assert.ok(response.ok, `${name}: registry ${response.status}`)
  return response.json()
}

const pending = []
for (const leaf of ["core", "account", "admin", "organizations"]) {
  const name = `@effect-auth-ui/${leaf}`
  const file = join(directory, `effect-auth-ui-${leaf}-${version}.tgz`)
  const pkg = JSON.parse(
    execFileSync("tar", ["-xOf", file, "package/package.json"], { encoding: "utf8" }),
  )
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, version)
  assert.equal(pkg.private, undefined)
  assert.deepEqual(pkg.publishConfig, { access: "public" })
  const integrity = `sha512-${createHash("sha512").update(readFileSync(file)).digest("base64")}`
  const current = await metadata(name)
  const tag = current["dist-tags"][channel]
  if (current.versions[version]) {
    assert.equal(
      current.versions[version].dist.integrity,
      integrity,
      `${name}: conflicting tarball`,
    )
    assert.equal(tag, version, `${name}: refusing to move an existing tag backwards`)
    continue
  }
  if (tag && channel === "beta") {
    assert.ok(
      beta.test(tag) && version.localeCompare(tag, "en", { numeric: true }) > 0,
      "Stale beta",
    )
  }
  if (tag && channel === "unstable") {
    assert.ok(
      dev.test(tag) && BigInt(dev.exec(tag)[1]) < BigInt(dev.exec(version)[1]),
      "Stale CI run",
    )
  }
  pending.push({ name, file, integrity })
}
for (const { name, file, integrity } of pending) {
  execFileSync(
    "npm",
    [
      "publish",
      file,
      "--registry",
      registry,
      "--ignore-scripts",
      "--tag",
      channel,
      "--access",
      "public",
    ],
    { stdio: "inherit" },
  )
  const published = await metadata(name)
  assert.equal(published.versions[version]?.dist.integrity, integrity, name)
  assert.equal(published["dist-tags"][channel], version, name)
}
