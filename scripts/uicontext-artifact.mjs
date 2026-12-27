import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { accountSources, sourceNames } from "./account-sources.mjs"
import { parse } from "parse5"

// Additional registry documents, hashed as parsed JSON like account-sources.mjs.
const pins = new Map(
  Object.entries({
    table: "8428ad0801676f7ddb1f93ca7d55af1163f135d92c6fb1c9dbbdc2eecc7779fe",
    avatar: "17050cfd02da664addfa9a387a0d5e159f9a4e4692732433fa97a6907bed4be2",
    menu: "c15634176f815328bc9f7ae561848af15c205d771e773863ca2141933a1c2c79",
    toast: "e7c7b22e872790aae0574971b488ebe375493d8ee0a274a524e28ca6f29cd54d",
    glyphs: "70be972a86abc71f099ad347aa1fc68ed68a402b7a455cc612e9dff6347639e9",
    tabs: "5f0b289fcf09403613710d6c605061384434d9add06d001b249ea7bd1d1b8ffc",
    popover: "9ab853253b22dd69524624fe0d9bc797f8e79d1eb647da90b73fd4b210f77fbe",
    kbd: "85ffb49ba84e455fcef0234c3ffcf2761d02acf08b28e11aa15f0595ecfa345c",
  }),
)

async function control(url) {
  const name = /^https:\/\/uicontext\.com\/r\/([\w-]+)\.json$/.exec(url)?.[1]
  if (sourceNames.includes(name)) return { files: [] }
  if (!pins.has(name)) throw Error(`Unknown control: ${url}`)
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw Error(`${url}: HTTP ${response.status}`)
  const item = await response.json()
  if (createHash("sha256").update(JSON.stringify(item)).digest("hex") !== pins.get(name))
    throw Error(`UiContext drift: ${name}`)
  return item
}

// Read files only, never install dependencies or run upstream update scripts.
export async function install(app, registry) {
  const files = await accountSources()
  const frozen = new Set(files.keys())
  const pending = new Set([
    ..."account-full organizations-full admin-full user-avatar user-button settings organization-switcher theme-switcher theme organization-tabs"
      .split(" ")
      .map((name) => `@effect-auth-ui/uicontext/${name}`),
    ..."organization-membership-client localization account-es admin-es organizations-es"
      .split(" ")
      .map((name) => `@effect-auth-ui/${name}`),
  ])
  for (const id of pending) {
    const local = /^@effect-auth-ui\/((?:uicontext\/)?[\w-]+)$/.exec(id)?.[1]
    const item = local
      ? JSON.parse(readFileSync(join(registry, local + ".json"), "utf8"))
      : await control(id)
    for (const dep of item.registryDependencies ?? []) pending.add(dep)
    for (const { target, content } of item.files) {
      if (!local && ["~/scripts/uicontext-lock.ts", "~/src/ui/uicontext/LICENSE"].includes(target))
        continue
      const prefix = local ? /^~\/src\/(?:ui\/auth|auth)\// : /^~\/src\/ui\/uicontext\/components\//
      if (!prefix.test(target) || !/^~\/(?:[\w-]+\/)+[\w.-]+\.ts$/.test(target))
        throw Error(`Unexpected target: ${target}`)
      const path = target.slice(2)
      if (frozen.has(path)) continue
      if (files.has(path) && files.get(path) !== content) throw Error(`Conflicting file: ${path}`)
      files.set(path, content)
    }
  }
  // Both generated trees must be new, never follow pre-existing symlinks.
  if (!lstatSync(join(app, "src")).isDirectory()) throw Error("Invalid app source")
  for (const dir of ["ui", "auth"]) mkdirSync(join(app, "src", dir))
  for (const [path, content] of files) {
    const dest = join(app, path)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content, { flag: "wx" })
  }
}

export function stage(dist, out) {
  const assets = join(dist, "assets")
  if (!lstatSync(dist).isDirectory() || !lstatSync(assets).isDirectory())
    throw Error("Invalid dist")
  const files = new Set(["index.html", "LICENSE", "THIRD_PARTY_NOTICES.txt"])
  for (const name of readdirSync(assets)) {
    if (!/^(?:index|spanish)-[\w-]+\.(?:js|css)$/.test(name))
      throw Error("Unexpected browser asset")
    files.add(`assets/${name}`)
  }
  for (const path of files) {
    const stat = lstatSync(join(dist, path))
    if (!stat.isFile() || !stat.size) throw Error("Unexpected browser asset")
  }
  const html = readFileSync(join(dist, "index.html"), "utf8")
  function entry(node) {
    if (node.tagName !== "script") return node.childNodes?.some(entry)
    const attr = (key) => node.attrs.find((a) => a.name === key)?.value
    const src = attr("src") ?? ""
    return (
      node.namespaceURI === "http://www.w3.org/1999/xhtml" &&
      !node.attrs.some((a) => a.name === "nomodule" || a.name === "language") &&
      ["", "module", "text/javascript", "application/javascript"].includes(attr("type") ?? "") &&
      /^\/assets\/index-[\w-]+\.js$/.test(src) &&
      files.has(src.slice(1))
    )
  }
  if (!entry(parse(html))) throw Error("Missing client entry")
  for (const [, path] of html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g))
    if (!files.has(path)) throw Error("Missing browser asset")
  mkdirSync(join(out, "assets"), { recursive: true })
  for (const path of files) copyFileSync(join(dist, path), join(out, path))
}

export function plan(cwd, previous = "") {
  const output = execFileSync(
    resolve("node_modules/.bin/nx"),
    ["run", "example-uicontext:deployment-plan", "--outputStyle=static"],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        NX_DAEMON: "false",
        NX_NO_CLOUD: "true",
        FORCE_COLOR: "0",
        EAU_PREVIOUS_UICONTEXT: previous,
      },
    },
  )
  const records = output
    .split("\n")
    .filter((line) => line.startsWith('{"example":'))
    .map(JSON.parse)
  const [row] = records
  if (
    records.length !== 1 ||
    row.example !== "uicontext" ||
    typeof row.hash !== "string" ||
    !row.hash ||
    row.deploy !== (row.hash !== previous)
  )
    throw Error("Invalid deployment-plan")
  return row.hash
}

if (import.meta.main) {
  const { BASE, REGISTRY, GITHUB_OUTPUT } = process.env
  if (!/^[a-f0-9]{40}$/.test(BASE)) throw Error("Missing comparison base")
  await using scratch = await mkdtempDisposable(join(tmpdir(), "ui-build-"))
  function snapshot(ref) {
    const dir = join(scratch.path, ref)
    mkdirSync(dir)
    const input = execFileSync("git", ["archive", ref], { maxBuffer: 64 * 1024 * 1024 })
    execFileSync("tar", ["-x", "-C", dir], { input })
    symlinkSync(resolve("node_modules"), join(dir, "node_modules"))
    return dir
  }
  const base = plan(snapshot(BASE))
  const head = snapshot("HEAD")
  if (plan(head, base) !== base) {
    const relative = "apps/example-uicontext"
    const app = join(head, relative)
    for (const dir of [dirname(app), app])
      if (!lstatSync(dir).isDirectory()) throw Error("Invalid app directory")
    symlinkSync(resolve(relative, "node_modules"), join(app, "node_modules"))
    await install(app, REGISTRY)
    execFileSync("pnpm", ["build:demo"], {
      stdio: "inherit",
      env: { ...process.env, pnpm_config_verify_deps_before_run: "error" },
    })
    execFileSync(resolve(relative, "node_modules/.bin/vite"), ["build"], {
      cwd: app,
      stdio: "inherit",
    })
    const out = mkdtempSync(join(tmpdir(), "ui-static-"))
    stage(join(app, "dist"), out)
    appendFileSync(GITHUB_OUTPUT, `directory=${out}\n`)
  }
}
