import { readFileSync } from "node:fs"

// git diff --no-renames -z includes both sides of moves. Never emit paths into Actions outputs.
const input = readFileSync(0, "utf8")
const paths = input.split("\0").slice(0, -1)
// On master, opt in only paths outside release inputs. The workspace always runs in full.
const master = process.argv.includes("--master")
const consumerOnly = /^(docs\/|apps\/(docs|playground|example-effectcn|example-uicontext)\/src\/)/
// release-channel.mjs validates notes and stamps these examples.
const releaseInputs = new Set([
  "docs/release-notes.md",
  "docs/community-preview.md",
  "apps/docs/src/components/OrganizationGuide.astro",
])
const checks = new Set()
let full = !paths.length || !input.endsWith("\0")

// Nx owns the library graph. These are additional consumers, including non-import
// edges (docs raw sources, tarballs and the two disposable shadcn hosts).
const rules = [
  [/^packages\/(core|account|admin|organizations)\//, "packed", "external", "browser"],
  [/^apps\/playground\/package\.json$/, "full"], // also resolves Vite, SQLite and Qadi for packed tests
  [/^apps\/playground\//, "browser"],
  [/^(apps\/example-(effectcn|uicontext)|packages\/distribution)\//, "docs", "external"],
  [/^scripts\/(external-install|standalone-examples)\.test\.mjs$/, "external"],
  [/^scripts\/optional-packages\.test\.mjs$/, "packed"],
  [/^(apps\/docs\/|CHANGELOG\.md$)/, "docs"],
  [/^(infra\/(pilot|demo|workers|private-uicontext)\/|alchemy\.run\.ts$|tsconfig\.alchemy\.json$)/],
  [/^(docs\/|\.nx\/version-plans\/|README\.md$|CONTRIBUTING\.md$|SECURITY\.md$)/],
]
for (const path of paths) {
  const rule = rules.find(([pattern]) => pattern.test(path))
  const requireFull = master && (!consumerOnly.test(path) || releaseInputs.has(path))
  if (!rule || rule.includes("full") || requireFull) {
    full = true
    break
  }
  for (const check of rule.slice(1)) checks.add(check)
}

const browser = full || checks.has("browser")
console.log(`full=${full}`)
console.log(`apps=${browser ? "docs,playground" : checks.has("docs") ? "docs" : ""}`)
console.log(`packed=${full || checks.has("packed")}`)
console.log(`external=${full || checks.has("external")}`)
console.log(`browser=${browser}`)
