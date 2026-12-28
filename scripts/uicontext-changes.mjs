import { execFileSync } from "node:child_process"
import { matchesGlob } from "node:path"
import app from "../apps/example-uicontext/package.json" with { type: "json" }
import nx from "../nx.json" with { type: "json" }
import { registryInputs } from "./example-registry-inputs.mjs"

// Only the trusted checkout supplies policy and executable code, never either Git snapshot.
const project = "apps/example-uicontext"
const inputs = app.nx.targets["deployment-plan"].inputs
const shared = nx.namedInputs.exampleDeployment
const patterns = inputs
  .flatMap((input) => (input === "exampleDeployment" ? shared : [input]))
  .filter((input) => typeof input === "string")
  .map((input) => input.replace("{workspaceRoot}/", "").replace("{projectRoot}", project))

function git(...args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })
}

const blob = (ref, path) => git("cat-file", "blob", `${ref}:${path}`)

// Compare direct resolutions in pnpm's generated importer format. This is not Nx's
// full dependency graph: transitive-only or integrity-only changes aren't inferred.
function resolutions(ref) {
  const lock = blob(ref, "pnpm-lock.yaml").toString()
  const versions = []
  for (const [name, group] of [
    [".", shared],
    [project, inputs],
  ]) {
    const importer = lock.split(`\n  ${name}:\n`)[1]?.split("\n\n")[0]
    if (!importer) throw Error(`Missing importer: ${name}`)
    const resolved = new Map()
    for (const [, dep, version] of importer.matchAll(
      /^      '?([^'\s]+)'?:\n        specifier: .*\n        version: (.+)$/gm,
    ))
      resolved.set(dep, version)
    for (const dep of group.flatMap((input) => input.externalDependencies ?? [])) {
      if (!resolved.has(dep)) throw Error(`Missing resolution: ${dep}`)
      versions.push(resolved.get(dep))
    }
  }
  return JSON.stringify(versions)
}

// The caller supplies validated full base/head commit SHAs in a local, trusted repository.
export function changedUiContext(base, head) {
  const fork = git("merge-base", base, head).toString().trim()
  const paths = git("diff-tree", "-r", "--no-renames", "--name-only", "-z", fork, head, "--")
    .toString()
    .split("\0")
  if (paths.some((path) => patterns.some((pattern) => matchesGlob(path, pattern)))) return true
  if (paths.includes("pnpm-lock.yaml") && resolutions(fork) !== resolutions(head)) return true
  const digest = (ref) => registryInputs("uicontext", (path) => blob(ref, path))
  return digest(fork) !== digest(head)
}
