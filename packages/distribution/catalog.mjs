import { writeFile } from "node:fs/promises"
import { NodeServices } from "@effect/platform-node"
import { buildCatalog } from "@stack-effect/author/Build"
import { defineTargets } from "@stack-effect/author/Define"
import * as Effect from "effect/Effect"
import { accountSources, dependencies } from "../../scripts/account-sources.mjs"

const [output, snapshots] = process.argv.slice(2)
if (!output)
  throw new Error("Usage: node packages/distribution/catalog.mjs OUTPUT.json [SNAPSHOTS]")
const sources = await accountSources(snapshots)
const file = (path, contents) => ({ _tag: "file", path: "{{stack:targetPath}}/" + path, contents })
const manifest = {
  name: "{{stack:packageName}}",
  private: true,
  type: "module",
  exports: { ".": "./src/ui/auth/index.ts" },
  dependencies,
}
const tsconfig = {
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
  },
  include: ["src"],
}
const target = defineTargets(import.meta.url, [
  {
    kind: "effect-auth-ui",
    title: "Effect Auth UI",
    description: "Editable Effect UI account views with UiContext controls.",
    defaultName: "auth-ui",
    placement: { root: "packages", defaultDirectory: "auth-ui" },
    supportedRuntimes: ["bun", "node"],
    contributions: [
      file("package.json", JSON.stringify(manifest, null, 2) + "\n"),
      file("tsconfig.json", JSON.stringify(tsconfig, null, 2) + "\n"),
      ...Array.from(sources, ([path, content]) => file(path, content)),
    ],
  },
])
const { json } = await Effect.runPromise(
  buildCatalog(
    { targets: [target], modules: [] },
    { catalogId: "effect-auth-ui", root: new URL("./", import.meta.url) },
  ).pipe(Effect.provide(NodeServices.layer)),
)
await writeFile(output, json, { flag: "wx" })
