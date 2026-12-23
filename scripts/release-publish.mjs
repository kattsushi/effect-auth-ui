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

async function metadata(name, signal) {
  const response = await fetch(registry + name.replace("/", "%2f"), {
    redirect: "error",
    cache: "no-store",
    signal,
  })
  if (response.status === 404) {
    // A propagation read may lag. Selection, however, already saw this package.
    if (!signal && channel === "unstable" && process.env.BASELINE !== undefined)
      throw new Error(`${name}: Missing package metadata`)
    return { versions: {}, "dist-tags": {} }
  }
  assert.ok(response.ok, `${name}: registry ${response.status}`)
  return response.json()
}

// npm can acknowledge an upload before the version or its tag is readable.
// Retry only public reads, never the upload itself.
async function verifyUpload(name, integrity) {
  const deadline = Date.now() + 10 * 60_000
  for (let attempt = 0; attempt <= 40; attempt++) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    const published = await metadata(name, AbortSignal.timeout(remaining))
    const entry = published.versions[version]
    if (entry) {
      assert.equal(entry.dist.integrity, integrity, `${name}: conflicting tarball`)
      if (published["dist-tags"][channel] === version) return
    }
    if (attempt < 40)
      await new Promise((done) => setTimeout(done, Math.min(15_000, deadline - Date.now())))
  }
  throw new Error(
    `Timed out waiting for ${name}@${version} on ${channel}; check npm before retrying`,
  )
}

const pending = []
const packages = ["core", "account", "admin", "organizations"].map((leaf) => {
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
  return { name, file, integrity }
})
// Fan out only public reads, never uploads. Validate every result before the first write.
const snapshots = await Promise.all(packages.map(({ name }) => metadata(name)))
for (const [index, { name, file, integrity }] of packages.entries()) {
  const current = snapshots[index]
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
  if (channel === "unstable" && process.env.BASELINE !== undefined) {
    const expected = process.env.BASELINE
    assert.ok(expected === "none" || dev.test(expected), "Invalid unstable baseline")
    assert.equal(tag, expected === "none" ? undefined : expected, "Unstable baseline changed")
    if (tag) assert.ok(current.versions[tag]?.dist?.integrity, "Missing unstable version")
    else assert.ok(!Object.keys(current.versions).some((v) => dev.test(v)), "Missing unstable tag")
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
  await verifyUpload(name, integrity)
}
