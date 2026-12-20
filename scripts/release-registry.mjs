import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

const scope = "@effect-auth-ui/"
const packages = ["core", "account", "admin", "organizations"]

export function isVersion(value) {
  if (typeof value !== "string") return false
  const match =
    /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/.exec(
      value,
    )
  // Numeric prerelease identifiers, unlike build identifiers, disallow leading zeroes.
  return match !== null && !match[1]?.split(".").some((id) => /^0\d+$/.test(id))
}

export async function readRelease(root) {
  const manifests = new Map()
  let version
  for (const name of packages) {
    const file = join(root, "packages", name, "package.json")
    const pkg = JSON.parse(await readFile(file, "utf8"))
    manifests.set(file, pkg)
    version ??= pkg.version
    if (pkg.name !== scope + name || !isVersion(pkg.version) || pkg.version !== version) {
      throw new Error(`Expected ${scope}${name} at a shared valid version ${version} in ${file}`)
    }
    if (
      (name === "admin" || name === "organizations") &&
      pkg.peerDependencies?.[scope + "core"] !== version
    ) {
      throw new Error(`${pkg.name} must pin ${scope}core@${version} as a peer`)
    }
  }
  return { version, manifests }
}

// Parse a parallel tree of source offsets so identical strings elsewhere stay byte-for-byte intact.
const jsonString = /"(?:[^"\\]|\\.)*"(\s*:)?/g

export async function syncRegistry(root) {
  const { version } = await readRelease(root)
  const { file, updated, count } = await planRegistry(root, version)
  if (count) await writeFile(file, updated)
  return count
}

export async function planRegistry(root, version, expected) {
  const pinned = new Set()
  const file = join(root, "registry.json")
  const source = await readFile(file, "utf8")
  const { items } = JSON.parse(source)
  const offsets = JSON.parse(
    source.replace(jsonString, (token, key, offset) => (key ? token : String(offset))),
  )
  const changes = new Map()
  let previous
  for (const [i, item] of items.entries()) {
    if (item.dependencies === undefined) continue
    if (!Array.isArray(item.dependencies)) throw new Error(`Invalid dependencies in item ${i}`)
    for (const [j, dep] of item.dependencies.entries()) {
      if (typeof dep !== "string") throw new Error(`Invalid dependency in item ${i}`)
      if (!dep.trimStart().startsWith(scope)) continue
      const separator = dep.indexOf("@", scope.length)
      const name = dep.slice(scope.length, separator)
      const pin = dep.slice(separator + 1)
      if (!dep.startsWith(scope) || !packages.includes(name) || !isVersion(pin)) {
        throw new Error(`Invalid ${scope} dependency: ${dep}`)
      }
      pinned.add(name)
      previous ??= pin
      if (previous !== pin) throw new Error(`Mixed ${scope} versions: ${previous} and ${pin}`)
      if (pin !== version)
        changes.set(offsets.items[i].dependencies[j], JSON.stringify(`${scope}${name}@${version}`))
    }
  }
  if (expected !== undefined && (previous !== expected || pinned.size !== packages.length)) {
    throw new Error("Expected current registry pins")
  }
  const updated = source.replace(jsonString, (token, key, offset) => changes.get(offset) ?? token)
  return { file, updated, count: changes.size }
}
