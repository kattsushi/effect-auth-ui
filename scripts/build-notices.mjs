import { createHash } from "node:crypto"
import { readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const read = (path) => readFileSync(path, "utf8")

function check(name, text) {
  const flat = text.replace(/\s+/g, " ")
  if (!/copyright\s+\S+/i.test(flat) || !/Permission is hereby granted/i.test(flat) ||
      !/OTHER DEALINGS IN THE SOFTWARE/i.test(flat)) {
    throw new Error(`Incomplete notice: ${name}`)
  }
  return text
}

// Follow pnpm's actual dependency links, including both versions of @aria-ui/utils.
// Never pick a version by scanning the store or consulting a hoisted package.
function dependency(modules, name, version) {
  const dir = realpathSync(join(modules, name))
  const pkg = JSON.parse(read(join(dir, "package.json")))
  if (pkg.name !== name || pkg.license !== "MIT" || (version && pkg.version !== version)) {
    throw new Error(`Review license: ${name}@${pkg.version}`)
  }
  const deps = resolve(dir, name.startsWith("@") ? "../.." : "..")
  return { dir, deps, label: name + "@" + pkg.version }
}

const workspace = fileURLToPath(new URL("../", import.meta.url))

export function writeNotices(target, out, root = workspace, consumer) {
  const project = check("LICENSE", read(join(root, "LICENSE")))
  const notices = []
  const app = target.replace("installed/", "example-")
  const modules = join(consumer ?? join(root, "apps", app), "node_modules")
  function add(name, text) {
    notices.push(name + "\n\n" + check(name, text).trim())
  }
  function installed(from, name, version) {
    const { dir, deps, label } = dependency(from, name, version)
    const file = ["vite", "tailwind-merge"].includes(name) ? "LICENSE.md" : "LICENSE"
    const text = read(join(dir, file))
    add(label, name === "vite" ? text.split("# Licenses of bundled dependencies")[0] : text)
    return deps
  }
  const mit = project.slice(project.indexOf("Permission is hereby granted"))
  installed(modules, "effect")
  const vite = installed(modules, "vite")
  if (target === "playground" || target.startsWith("example-")) {
    installed(modules, "@yielded/auth")
  }
  if (target === "playground") installed(vite, "rolldown")
  if (target === "docs") {
    installed(modules, "astro")
    installed(modules, "starlight-sidebar-topics-dropdown")
    const nova = installed(modules, "starlight-theme-nova", "0.12.3")
    installed(nova, "astro-theme-toggle")
    installed(nova, "@aria-ui/utils")
    const core = installed(nova, "@aria-ui/core")
    for (const name of ["alien-signals", "server-dom-shim", "@zag-js/dom-query"]) installed(core, name)
    const renderer = installed(nova, "shiki-twoslash-renderer")
    const elements = installed(renderer, "@aria-ui/elements")
    installed(elements, "@aria-ui/utils")
    const floating = installed(elements, "@floating-ui/dom")
    installed(floating, "@floating-ui/core")
    installed(floating, "@floating-ui/utils")

    const starlight = installed(modules, "@astrojs/starlight")
    const astroCode = installed(starlight, "astro-expressive-code")
    const rehype = dependency(astroCode, "rehype-expressive-code")
    const code = dependency(rehype.deps, "expressive-code")
    for (const part of ["core", "plugin-frames", "plugin-text-markers"]) {
      installed(code.deps, "@expressive-code/" + part)
    }

    const pagefind = dependency(starlight, "pagefind", "1.6.0")
    const ui = dependency(starlight, "@pagefind/default-ui", "1.6.0")
    add(pagefind.label + " / " + ui.label, read(join(pagefind.dir, "LICENSE/LICENSE")))
    add("Pagefind companion: vscode-ripgrep", read(join(pagefind.dir, "LICENSE/LICENSE-vscode-ripgrep")))
    const snapshot = (name) => read(join(root, "licenses", name + ".txt"))
    // These snapshots include non-MIT terms. Verify each complete reviewed text.
    for (const [name, label, digest] of [
      ["Fflate", "Pagefind decompression: fflate", "09edb7d111972cbb9e4c633627d8f7ced76c5a0b88941238def940d930d2d336"],
      ["PagefindWasm", "Pagefind 1.6.0: WASM runtime notices", "a05f4081c076ec44f82256749cac6ba51399a013f42db4fa1691ee349e768a46"],
      ["Minicbor", "Pagefind WASM: minicbor 2.3.1", "8a1af140fdfbf5afd3df27f7e662f989c5b963a300020dfafce42033cae9e004"],
    ]) {
      const text = snapshot(name).replaceAll("\r\n", "\n")
      if (createHash("sha256").update(text).digest("hex") !== digest) {
        throw new Error(`Incomplete notice: ${name} (review snapshot against upstream)`)
      }
      notices.push(label + "\n\n" + text.trim())
    }
    add("Pagefind Highlight: mark.js 8.11.1", snapshot("Mark"))
    add("Pagefind UI: Svelte 4.2.20 (upstream lockfile)", snapshot("Svelte"))
    add("Nova CSS: tailwindcss@4.3.3", snapshot("Tailwind"))
    add("Nova icons: Tabler", snapshot("Tabler"))
    const lucide = snapshot("Lucide")
    if (!lucide.includes("Permission to use, copy, modify, and/or distribute") ||
        !lucide.includes("USE OR PERFORMANCE OF THIS SOFTWARE") ||
        !lucide.includes("Lucide Icons and Contributors") || !lucide.includes("Cole Bemis")) {
      throw new Error("Incomplete notice: Lucide / Feather")
    }
    add("Nova icons: Lucide / Feather", lucide)

    const opsydyn = dependency(modules, "@opsydyn/astro-effect-ui", "1.0.0-next.6")
    notices.push([
      opsydyn.label + " — MIT License",
      "https://www.npmjs.com/package/@opsydyn/astro-effect-ui/v/1.0.0-next.6",
      "No copyright notice supplied in the published package.",
      "",
      mit.trim(),
    ].join("\n"))
  } else if (target.endsWith("uicontext")) {
    const ui = read(join(root, "THIRD_PARTY_NOTICES.md")).split("```text\n")[1]?.split("```")[0]
    if (!ui?.includes("Copyright (c) 2026 Checkfu")) throw new Error("Incomplete notice: UiContext")
    add("UiContext", ui)
    const stylex = dependency(modules, "@stylexjs/stylex", "0.19.2")
    const header = read(join(stylex.dir, "lib/es/stylex.d.ts")).match(/Copyright .+/)?.[0]
    if (!header) throw new Error("Incomplete notice: StyleX")
    add(stylex.label, header + "\n\n" + mit)
  } else if (target.endsWith("effectcn")) {
    installed(modules, "tailwind-merge")
    installed(modules, "tailwindcss")
    notices.push("effectcn controls and styles: local only; redistribution terms unverified.")
  } else if (target !== "playground") {
    throw new Error(`Unknown notice target: ${target}`)
  }
  writeFileSync(join(out, "LICENSE"), project)
  writeFileSync(join(out, "THIRD_PARTY_NOTICES.txt"), notices.join("\n\n---\n\n") + "\n")
}

export function noticePlugin(target) {
  return {
    name: "build-notices",
    apply: "build",
    writeBundle({ dir }) {
      writeNotices(target, dir)
    },
  }
}
