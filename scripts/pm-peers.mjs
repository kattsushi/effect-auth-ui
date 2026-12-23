import { existsSync, globSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { join, sep } from "node:path"

// Check the providers Node can actually load, not all versions in Bun's store.
// Real paths distinguish different peer contexts for the same package version.
export function peerIssues(root, satisfies) {
  root = realpathSync(root)
  function manifestPath(path) {
    const file = realpathSync(path)
    if (!file.startsWith(root + sep)) throw new Error("Manifest escapes the isolated installation")
    return file
  }
  const manifests = new Map()
  function read(file) {
    if (!manifests.has(file)) manifests.set(file, JSON.parse(readFileSync(file, "utf8")))
    return manifests.get(file)
  }
  const entry = manifestPath(join(root, "package.json"))
  const workspaces = read(entry).workspaces?.packages ?? []
  const roots = new Set([entry])
  for (const dir of globSync(workspaces, { cwd: root })) {
    const file = join(root, dir, "package.json")
    if (existsSync(file)) roots.add(manifestPath(file))
  }
  const queue = new Set(roots),
    issues = []
  for (const file of queue) {
    const pkg = read(file)
    // resolve.paths avoids relying on a package exporting its own package.json.
    const paths = createRequire(file)
      .resolve.paths("peer-provider")
      .filter((p) => p.startsWith(root + sep))
    const required = { ...pkg.dependencies, ...(roots.has(file) ? pkg.devDependencies : {}) }
    for (const name of Object.keys({
      ...required,
      ...pkg.optionalDependencies,
      ...pkg.peerDependencies,
    })) {
      const path = paths.map((dir) => join(dir, name, "package.json")).find(existsSync)
      const provider = path && manifestPath(path)
      if (provider) {
        queue.add(provider)
      } else if (
        Object.hasOwn(required, name) &&
        !Object.hasOwn(pkg.optionalDependencies ?? {}, name)
      )
        throw new Error(`Missing dependency: ${name}`)
      const range = pkg.peerDependencies?.[name]
      if (
        typeof range !== "string" ||
        (!provider && pkg.peerDependenciesMeta?.[name]?.optional === true)
      )
        continue
      const version = provider && read(provider).version
      if (!version || !satisfies(version, range, { includePrerelease: true, loose: true }))
        issues.push(`${pkg.name} requires ${name}@${range}; found ${version ?? "missing"}`)
    }
  }
  return issues.sort()
}
