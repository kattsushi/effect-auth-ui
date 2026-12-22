import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const variant = process.argv[2]
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
const { items } = json("registry.json")
const byName = new Map(items.map((item) => [item.name, item]))
const hash = createHash("sha256")
const add = (value) => hash.update(JSON.stringify(value)).update("\0")
const seen = new Set()
function visit(name) {
  if (seen.has(name)) return
  seen.add(name)
  const item = byName.get(name)
  if (!item) throw new Error(`Missing registry item: ${name}`)
  const { type, files, dependencies = [], registryDependencies = [] } = item
  // The examples use workspace packages, not the registry's release stamp.
  add([
    name,
    type,
    files,
    dependencies.map((dep) => dep.replace(/^(@effect-auth-ui\/[^@]+)@.+$/, "$1")),
    registryDependencies,
  ])
  for (const file of files) hash.update(readFileSync(file.path)).update("\0")
  for (const dep of registryDependencies)
    if (dep.startsWith("@effect-auth-ui/")) visit(dep.slice("@effect-auth-ui/".length))
}
// Entry points installed by the standalone consumer journey.
for (const item of [
  "account-panel",
  "organization-membership-panel",
  "organizations-full",
  "admin-full",
  "user-avatar",
  "user-button",
  "settings",
  "organization-switcher",
  "theme-switcher",
  "theme",
  "organization-tabs",
])
  visit(`${variant}/${item}`)
for (const item of [
  "account-server",
  "organization-membership-server",
  "organization-membership-client",
  "localization",
  "account-es",
  "admin-es",
  "organizations-es",
])
  visit(item)
const app = json(`apps/example-${variant}/package.json`)
add([app.type, app.imports, app.scripts.build, app.scripts.serve, app.dependencies])
for (const [name, source] of Object.entries(app.dependencies)) {
  if (!source.startsWith("workspace:")) continue
  const pkg = json(`packages/${name.split("/")[1]}/package.json`)
  add([pkg.type, pkg.exports, pkg.scripts.build, pkg.dependencies])
}
console.log(hash.digest("hex"))
