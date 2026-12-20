import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { writeNotices } from "./build-notices.mjs"

const [ui, cn, ...extra] = process.argv.slice(2)
if (!ui || !cn || extra.length) {
  throw new Error("Usage: node scripts/preview-variants.mjs UICONTEXT_APP EFFECTCN_APP")
}

const root = fileURLToPath(new URL("../", import.meta.url))
const docs = join(root, "apps/docs")
const scratch = mkdtempSync(join(tmpdir(), "account-previews-"))

const controls = []
const items = JSON.parse(readFileSync(join(root, "registry.json"), "utf8")).items
// Directory demos compose installed leaves with the same paging helpers as the panels.
// Only stage demos whose optional controls exist in this particular consumer.
const demos = [
  ["admin-user-list", "admin", []],
  [
    "organization-members",
    "members",
    [
      "organization-member-page",
      "organization-input",
      "organization-filter",
      "organization-filter-props",
      "organization-roles",
      "organization-membership-client",
    ],
  ],
  [
    "organization-invitations",
    "invitations",
    [
      "organization-invitation-page",
      "organization-filter",
      "organization-filter-props",
      "organization-membership-client",
    ],
  ],
  [
    "organization-role-editor",
    "roles",
    ["organization-policy", "organization-filter", "organization-filter-props"],
  ],
]
function prepare(variant, consumer) {
  const app = resolve(consumer)
  const work = join(scratch, variant)
  const src = join(work, "src")
  const installed = join(app, "src/ui/auth")
  const uiContext = variant === "uicontext"
  const adapter = uiContext ? "uicontext.ts" : "effectcn.ts"
  const registry = "registry/ui/effect-auth-ui/"
  const files = {
    "index.ts": registry + adapter,
    "account-views.ts": registry + "account-views.ts",
    "sign-in.ts": registry + "sign-in.ts",
    "sign-up.ts": registry + "sign-up.ts",
    "session.ts": registry + "session.ts",
  }
  for (const name of [
    "user-avatar",
    "user-button",
    "organization-selector",
    "settings",
    "organization-tabs",
    "theme-switcher",
    "theme",
  ]) {
    if (!existsSync(join(installed, name + ".ts"))) continue
    files[name + ".ts"] = registry + name + "-" + adapter
    controls.push(variant + "/" + name)
  }
  for (const [name, source] of [["organization-create", "organizations/organization-create.ts"]]) {
    if (!existsSync(join(installed, name + ".ts"))) continue
    files[name + ".ts"] = registry + source
    controls.push(variant + "/" + name)
  }
  const enabled = []
  const helpersByTarget = new Map(
    items
      .filter((item) => item.name.startsWith(`${variant}/organization`))
      .flatMap((item) => item.files.map((file) => [file.target, file])),
  )
  for (const [view, demo, helpers] of demos) {
    const item = items.find((item) => item.name === `${variant}/${view}`)
    const sources = [
      ...item.files,
      ...helpers.map((name) => helpersByTarget.get(`~/src/ui/auth/${name}.ts`)),
    ]
    if (!sources.every((file) => existsSync(join(app, file.target.slice(2))))) continue
    for (const file of sources) files[file.target.slice("~/src/ui/auth/".length)] = file.path
    enabled.push([view, demo])
    controls.push(`${variant}/${view}`)
  }
  for (const [name, source] of Object.entries(files)) {
    if (!readFileSync(join(installed, name)).equals(readFileSync(join(root, source)))) {
      throw new Error(`Stale or modified ${variant} installation: ${name}`)
    }
  }

  mkdirSync(src, { recursive: true })
  symlinkSync(join(app, "node_modules"), join(work, "node_modules"), "dir")
  cpSync(join(app, "package.json"), join(work, "package.json"))
  for (const path of uiContext
    ? ["ui/auth", "ui/uicontext", "styles.css"]
    : ["ui/auth", "ui/button.ts", "ui/input.ts", "lib/cn.ts", "styles"]) {
    cpSync(join(app, "src", path), join(src, path), { recursive: true })
  }
  if (!uiContext) {
    for (const name of [
      "avatar",
      "card",
      "dialog",
      "menu",
      "radio-group",
      "select",
      "tabs",
      "table",
    ]) {
      const file = "ui/" + name + ".ts"
      if (existsSync(join(app, "src", file))) cpSync(join(app, "src", file), join(src, file))
    }
  }
  cpSync(join(docs, "src/components/account-preview.ts"), join(src, "account-preview.ts"))
  const preview = join(root, "scripts/preview")
  cpSync(preview, work, { recursive: true, filter: (path) => !path.endsWith("-demo.ts") })
  for (const [view, demo] of enabled) {
    cpSync(join(preview, "src", `${demo}-demo.ts`), join(src, `${view}-demo.ts`))
  }
  const css = uiContext ? "./styles.css" : "./styles/tailwind.css"
  writeFileSync(join(src, "theme.ts"), `import "${css}"\n`)
  return work
}

const first = prepare("uicontext", ui)
const second = prepare("effectcn", cn)
for (const [mode, cwd] of Object.entries({ uicontext: first, effectcn: second })) {
  execFileSync(
    join(cwd, "node_modules/.bin/vite"),
    ["build", "--configLoader", "native", "--mode", mode],
    { cwd, stdio: "inherit" },
  )
}
// Astro renames prerendered assets, so keep the output on the docs volume.
mkdirSync(join(docs, ".cache"), { recursive: true })
const site = mkdtempSync(join(docs, ".cache/installed-site-"))
execFileSync(join(docs, "node_modules/.bin/astro"), ["build", "--outDir", site], {
  cwd: docs,
  env: {
    ...process.env,
    EFFECT_AUTH_UI_PREVIEWS: "installed",
    EFFECT_AUTH_UI_CONTROLS: controls.join(","),
  },
  stdio: "inherit",
})
for (const variant of ["uicontext", "effectcn"]) {
  const work = join(scratch, variant)
  writeNotices("installed/" + variant, join(work, "dist"), root, work)
  cpSync(join(scratch, variant, "dist"), join(site, "installed", variant), { recursive: true })
}
const uiDir = join(site, "installed/uicontext")
cpSync(join(uiDir, "LICENSE"), join(uiDir, "PROJECT-LICENSE"))
cpSync(join(first, "src/ui/uicontext/LICENSE"), join(uiDir, "LICENSE"))
console.log("Local preview directory:", site)
