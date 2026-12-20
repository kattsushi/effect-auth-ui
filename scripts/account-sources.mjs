import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

// Hash the parsed registry document, not its transport whitespace.
const pins = {
  button: "2acf6d62c3fc5f07fe8cc48b2aa7196db03d7d2be6fd65ac40bd96c264528cb4",
  input: "d0c4d1eaaee131ada5fc9256e2971767354716ef5cbb4e365b6347fd28bc6c0c",
  "inline-notice": "a0d47e46c7e62e800684729abfd294e41a16a9a0f5358703afac7e96d5ae8dc2",
}

export const dependencies = { effect: "4.2.1", "@stylexjs/stylex": "0.19.2" }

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
