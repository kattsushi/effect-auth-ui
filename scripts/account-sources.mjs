import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

// Hash the parsed registry document, not its transport whitespace.
const pins = {
  button: "0cb2c93cdb83ec95d27e1c6b65e2511eff15c38aa807602c88ed74a1e13b4a0b",
  input: "1ab0464f213e6a72ea116b7f2a580da11ee75e971af43acdd636b9ebfa519a61",
  "inline-notice": "87bc182d398255ffc6219ac38c6766b9c23e91abdc0077118c75827f206d066e",
}

export const dependencies = { effect: "4.2.2", "@stylexjs/stylex": "0.19.2" }

async function upstream(name, directory) {
  const url = `https://uicontext.com/r/${name}.json`
  if (directory) return JSON.parse(await readFile(join(directory, name + ".json"), "utf8"))
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response.json()
}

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
  for (const [name, digest] of Object.entries(pins)) {
    const item = await upstream(name, directory)
    if (createHash("sha256").update(JSON.stringify(item)).digest("hex") !== digest) {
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
