import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

// Hash the parsed registry document, not its transport whitespace.
const pins = {
  button: "ec68dcf1b6829b188e189365fd6bd2c56e1057a2d101766e29f020876f72e871",
  input: "a96d726e29e217bea6826232b69e4777d6372a06cf86b111afff9218d31289ef",
  "inline-notice": "e18b79d13e978b71688e504b75602d093259cef814f0df3a7dcec0010ac9e45c",
}

export const dependencies = { effect: "4.2.2", "@stylexjs/stylex": "0.19.2" }

const reviewed = fileURLToPath(new URL("./uicontext/", import.meta.url))

export function matchesPin(name, document) {
  return createHash("sha256").update(JSON.stringify(document)).digest("hex") === pins[name]
}

export const sourceNames = Object.freeze(Object.keys(pins))

// Type import.meta.env without requiring Vite types in the generated package.
function compatible(path, source) {
  if (path.endsWith("/Locale.ts")) {
    return source.replace(
      "import.meta.env?.DEV",
      "(import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV",
    )
  }
  return source
}

export async function accountSources(directory) {
  const files = new Map()
  for (const name of sourceNames) {
    const item = JSON.parse(await readFile(join(directory || reviewed, name + ".json"), "utf8"))
    if (!matchesPin(name, item)) {
      throw new Error(`UiContext ${name} changed; review before updating its pin`)
    }
    for (const { path: source, type, target, content } of item.files) {
      // The pin covers the helper too. Stack ships UI sources, not app update tooling.
      if (
        source === "registry/app-setup/uicontext-lock.ts" &&
        type === "registry:file" &&
        target === "~/scripts/uicontext-lock.ts"
      )
        continue
      if (!target.startsWith("~/src/ui/uicontext/") || target.includes("..")) {
        throw new Error(`Unexpected UiContext target: ${target}`)
      }
      const path = target.slice(2)
      if (files.has(path) && files.get(path) !== content)
        throw new Error(`Conflicting file: ${path}`)
      files.set(path, content)
    }
  }
  for (const [path, content] of files) files.set(path, compatible(path, content))
  for (const [name, location] of [
    ["account-views.ts", "../registry/ui/effect-auth-ui/account-views.ts"],
    ["index.ts", "../registry/ui/effect-auth-ui/uicontext.ts"],
  ]) {
    files.set("src/ui/auth/" + name, await readFile(new URL(location, import.meta.url), "utf8"))
  }
  return files
}
