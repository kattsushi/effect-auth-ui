// Preparation only: no publication, Git commits, tags, pushes or deployments.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, readdir, writeFile } from "node:fs/promises"
import { releaseChangelog, releaseVersion } from "nx/release"
import { syncRegistry } from "./release-registry.mjs"

process.chdir(`${import.meta.dirname}/..`)
const args = process.argv.slice(2)
const prepare = args.length === 1 && args[0] === "--prepare"
if (args.length && !prepare) throw new Error("Usage: node scripts/release.mjs [--prepare]")
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
const read = (path) => readFile(path, "utf8")
const directory = ".nx/version-plans"
const plans = existsSync(directory)
  ? (await readdir(directory)).filter((p) => p.endsWith(".md"))
  : []
if (!plans.length) {
  if (prepare) throw new Error("No pending version plans")
  console.log("No pending version plans")
  process.exit(0)
}
if (prepare) {
  assert.match(git("branch", "--show-current"), /^release\/.+/, "Use a dedicated release/ branch")
  assert.ok(!git("status", "--porcelain"), "Prepare in a clean checkout")
}
const { release } = JSON.parse(await read("nx.json"))
const packages = ["account", "admin", "core", "organizations"].map(
  (name) => `@effect-auth-ui/${name}`,
)
assert.deepEqual(release.projects.toSorted(), packages)
assert.equal(release.projectsRelationship, "fixed")
const { version: current } = JSON.parse(await read("packages/core/package.json"))
for (const name of packages) {
  const pkg = JSON.parse(await read(`packages/${name.split("/")[1]}/package.json`))
  assert.equal(pkg.name, name)
  assert.equal(pkg.version, current)
  assert.equal(pkg.private, true)
}
for (const plan of plans) {
  assert.match(
    await read(`${directory}/${plan}`),
    /\*\*Registry migration:\*\* \S/,
    `${plan}: describe registry migration or say None`,
  )
}
// The first beta is already versioned on disk. Applying a prerelease bump
// before its first release would silently skip beta.1.
const firstRelease = plans.includes("initial.md")
if (firstRelease) {
  assert.equal(current, "0.1.0-beta.1")
  assert.ok(
    !existsSync("CHANGELOG.md") && !git("tag", "--list", "v[0-9]*"),
    "Initial release already prepared",
  )
}
const options = {
  dryRun: !prepare,
  firstRelease,
  interactive: false,
  gitCommit: false,
  gitTag: false,
  gitPush: false,
  stageChanges: false,
}
const result = firstRelease ? null : await releaseVersion({ ...options, preid: "beta" })
const version = firstRelease ? current : result.workspaceVersion
assert.ok(version, "Nx found no version bump")
if (result) {
  for (const name of packages) assert.equal(result.projectsVersionData[name]?.newVersion, version)
}
if (prepare) {
  const changed = await syncRegistry(process.cwd())
  console.log(`Updated ${changed} registry pins`)
  if (current !== version) {
    for (const file of [
      "registry/README.md",
      "registry/greenfield.md",
      "docs/community-preview.md",
      "packages/account/README.md",
      "packages/core/README.md",
      "apps/docs/src/components/OrganizationGuide.astro",
    ]) {
      const source = await read(file)
      await writeFile(file, source.replaceAll(current, version))
    }
  }
}
const { workspaceChangelog } = await releaseChangelog({
  ...options,
  version,
  versionData: result?.projectsVersionData,
})
const notes = workspaceChangelog.contents
assert.ok(notes.includes(`## ${version}`) && notes.includes("Registry migration:"))
if (prepare) {
  const changelog = (await read("CHANGELOG.md")).trimEnd() + "\n"
  assert.ok(changelog.startsWith(notes.trimEnd()))
  await writeFile("CHANGELOG.md", changelog)
  // The latest entry doubles as the body for an eventual GitHub Release.
  await writeFile("docs/release-notes.md", `${notes.trimEnd()}\n`)
  await writeFile(
    "apps/docs/src/content/docs/releases.md",
    `---\ntitle: Release notes\n---\n\n${changelog}`,
  )
}
console.log(prepare ? "Prepared for review" : "Preview only", `v${version}`)
console.log(notes)
