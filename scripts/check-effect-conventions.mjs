import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"

// Include new sources before staging, but never scan installed controls or generated output.
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  {
    encoding: "utf8",
  },
).split("\0")
let failures = 0
function report(file, message) {
  console.error(`${file}: ${message}`)
  failures++
}

for (const file of files) {
  if (
    !/^(apps|packages|registry|scripts|docs)\//.test(file) &&
    file !== "README.md" &&
    file !== "CONTRIBUTING.md"
  )
    continue
  if (!/\.(?:[cm]?[jt]sx?|astro|mdx?)$/.test(file)) continue
  if (!existsSync(file)) continue
  const source = readFileSync(file, "utf8")
  // Also cover imports in Markdown, Astro templates and generated guide snippets.
  const imports =
    /\bimport\b\s*(?:type\s+)?(?:\{[^}]*\}|\w+(?:\s*,\s*\{[^}]*\})?|\*\s*as\s+\w+)\s*from\s*["'](effect(?:\/[^"']*)?)["']/g
  for (const match of source.matchAll(imports)) {
    if (match[1] === "effect" || !/^import\s*(?:type\s+)?\*\s*as\s+/.test(match[0])) {
      const line = source.slice(0, match.index).split("\n").length
      report(`${file}:${line}`, `use a namespace import from an Effect module, not ${match[1]}`)
    }
  }
  if (
    /^packages\/.*\.(?:test|spec)\.ts$/.test(file) &&
    /\bEffect\.run(?:Promise|Sync)(?:Exit)?\s*\(/.test(source)
  ) {
    report(file, "let it.effect or it.live run the Effect")
  }
  if (/^(?:packages\/.*\.(?:test|spec)|apps\/.*\.test)\.[cm]?[jt]sx?$/.test(file)) {
    if (
      !/from\s*["']@effect\/vitest["']/.test(source) ||
      /from\s*["'](?:node:(?:test|assert(?:\/strict)?)|vitest)["']/.test(source)
    ) {
      report(file, "use @effect/vitest for application and library tests")
    }
  }
}
if (failures > 0) process.exitCode = 1
