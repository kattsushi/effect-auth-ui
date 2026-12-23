import { readFile, readdir, writeFile } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"
import { isVersion, planRegistry, readRelease } from "./release-registry.mjs"

const read = (file) => readFile(file, "utf8")
const beta = /^(\d+\.\d+\.\d+-beta\.)(\d+)$/
const examples = [
  "registry/README.md",
  "registry/greenfield.md",
  "docs/community-preview.md",
  "packages/account/README.md",
  "packages/core/README.md",
  "apps/docs/src/components/OrganizationGuide.astro",
]

function unstableVersion(base, run, json) {
  if (!/^[1-9]\d*$/.test(run)) throw new Error("Expected a positive run number")
  const invalid = new Error("Expected a JSON array of published v-tags")
  let tags
  try {
    tags = JSON.parse(json)
  } catch {
    throw invalid
  }
  if (!Array.isArray(tags)) throw invalid
  const [, line, number] = beta.exec(base)
  for (const tag of tags) {
    if (typeof tag !== "string" || !tag.startsWith("v") || !isVersion(tag.slice(1))) throw invalid
    const published = beta.exec(tag.slice(1))
    if (published?.[1] === line && BigInt(published[2]) > BigInt(number)) {
      throw new Error("A newer beta is already published")
    }
  }
  const next = tags.includes(`v${base}`) ? `${line}${BigInt(number) + 1n}` : base
  return `${next}.dev.${run}`
}

async function validateNotes(version) {
  const plans = await readdir(".nx/version-plans").catch((error) => {
    if (error.code === "ENOENT") return []
    throw error
  })
  if (plans.some((p) => p.endsWith(".md"))) throw new Error("Pending Nx version plans")
  const latest = (await read("CHANGELOG.md")).split(/\n## /, 1)[0].trimEnd()
  const notes = (await read("docs/release-notes.md")).trimEnd()
  if (
    latest !== notes ||
    !notes.startsWith(`## ${version}\n`) ||
    !/\*\*Registry migration:\*\* \S/.test(notes)
  ) {
    throw new Error("Expected matching latest beta notes")
  }
}

export async function planChannel(args, { published, selective = false } = {}) {
  const [mode, run, tags] = args
  if (!(mode === "beta" && args.length === 1) && !(mode === "unstable" && args.length === 3)) {
    throw new Error(
      "Usage: node scripts/release-channel.mjs beta | unstable <run-number> <published-v-tags-json>",
    )
  }
  const { version: base, manifests } = await readRelease(".")
  if (!beta.test(base)) throw new Error("Expected a shared X.Y.Z-beta.N version")
  const { release } = JSON.parse(await read("nx.json"))
  const names = [...manifests.values()].map((pkg) => pkg.name).sort()
  if (
    release?.projectsRelationship !== "fixed" ||
    release.versionPlans !== true ||
    release.groups ||
    !Array.isArray(release.projects) ||
    !isDeepStrictEqual(release.projects.sort(), names)
  ) {
    throw new Error("Expected the fixed Nx release group")
  }
  const version = mode === "beta" ? base : (published ?? unstableVersion(base, run, tags))
  const registry = await planRegistry(".", version, base)
  const updates = new Map([[registry.file, registry.updated]])
  for (const [file, pkg] of manifests) {
    if (
      Object.hasOwn(pkg, "private") ||
      !isDeepStrictEqual(pkg.publishConfig, { access: "public" })
    ) {
      throw new Error(`Expected public access only for ${pkg.name}`)
    }
    for (const [peer, pin] of Object.entries(pkg.peerDependencies ?? {})) {
      if (!peer.startsWith("@effect-auth-ui/")) continue
      if (!names.includes(peer) || pin !== base)
        throw new Error(`Invalid ${peer} peer in ${pkg.name}`)
      pkg.peerDependencies[peer] = version
    }
    pkg.version = version
    updates.set(file, JSON.stringify(pkg, null, 2) + "\n")
  }
  if (mode === "beta") {
    await validateNotes(base)
    return { version: base, updates: new Map() }
  }
  // Match whole beta numbers, including those embedded in .tgz names.
  const token = new RegExp(`(?<![\\d.])${base.replaceAll(".", "\\.")}(?!\\d)`, "g")
  for (const file of examples) {
    const source = await read(file)
    const leaf = file.match(/^packages\/(core|account)\/README\.md$/)?.[1]
    // In a package, only the generated tarball example is a channel stamp.
    if (selective && leaf) {
      const archive = (v) => `effect-auth-ui-${leaf}-${v}.tgz`
      updates.set(file, source.replaceAll(archive(base), archive(version)))
    } else {
      updates.set(file, source.replaceAll(token, version))
    }
  }
  return { version, updates }
}

export async function stamp({ updates }) {
  for (const [file, content] of updates) await writeFile(file, content)
}

if (import.meta.main) {
  try {
    const plan = await planChannel(process.argv.slice(2))
    await stamp(plan)
    console.log(plan.version)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
