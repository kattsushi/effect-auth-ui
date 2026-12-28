import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { changedUiContext } from "./uicontext-changes.mjs"

const app = "apps/example-uicontext"
function fixture(t) {
  const root = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), "ui-changes-"))
  t.after(() => {
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  })
  for (const path of [
    "registry.json",
    "registry",
    "pnpm-lock.yaml",
    `${app}/package.json`,
    ...["account", "core", "admin", "organizations"].map((name) => `packages/${name}/package.json`),
  ])
    cpSync(path, join(dir, path), { recursive: true })
  process.chdir(dir)
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
  git("init", "-q")
  function snapshot(parent, files) {
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, contents)
    }
    git("add", "-f", ".")
    return git(
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "commit-tree",
      git("write-tree"),
      "-m",
      "fixture",
      ...(parent ? ["-p", parent] : []),
    )
  }
  const base = snapshot(null, { [`${app}/index.html`]: "original" })
  return { base, snapshot }
}

test("PR ownership ignores base-only changes, unrelated inputs, release stamps and PR scripts", (t) => {
  const { base, snapshot } = fixture(t)
  const registry = JSON.parse(readFileSync("registry.json"))
  for (const item of registry.items) {
    if (item.dependencies)
      item.dependencies = item.dependencies.map((dep) =>
        dep.replace(/^(@effect-auth-ui\/[^@]+)@.+$/, "$1@9.0.0"),
      )
  }
  const pkg = JSON.parse(readFileSync("packages/core/package.json"))
  const advanced = snapshot(base, { [`${app}/index.html`]: "base only" })
  const head = snapshot(base, {
    [`${app}/index.html`]: "original",
    "docs/guide.md": "docs",
    "infra/workers/effectcn.ts": "effectcn",
    "apps/example-effectcn/index.html": "effectcn",
    "registry/ui/effect-auth-ui/user-button-effectcn.ts": "effectcn",
    "registry.json": JSON.stringify(registry),
    "packages/core/package.json": JSON.stringify({ ...pkg, version: "9.0.0" }),
    "scripts/example-registry-inputs.mjs": "throw Error('untrusted')",
    "pnpm-lock.yaml": readFileSync("pnpm-lock.yaml", "utf8").replace(
      /(  apps\/docs:\n[\s\S]*?        version: ).*/,
      "$1new",
    ),
  })
  assert.equal(changedUiContext(advanced, head), false)
  assert.equal(changedUiContext(head, advanced), true)
})

test("protected deployment paths select even when PR configuration removes them", (t) => {
  const { base, snapshot } = fixture(t)
  let previous = snapshot(base, { "nx.json": "{}" })
  assert.equal(changedUiContext(base, previous), false)
  for (const path of [
    `${app}/src/main.ts`,
    `${app}/vite.config.ts`,
    "infra/demo/gateway.ts",
    "infra/workers/uicontext.ts",
    "infra/workers/runtime.ts",
    "infra/workers/demo-challenge.js",
    "packages/admin/src/a.ts",
    "packages/core/tsconfig.build.json",
    "packages/config-typescript/base.json",
  ]) {
    const head = snapshot(previous, { [path]: "changed" })
    assert.equal(changedUiContext(previous, head), true, path)
    previous = head
  }
})

test("consumed registry, manifest and external dependency changes select independently", (t) => {
  const { base, snapshot } = fixture(t)
  let previous = base
  const registry = JSON.parse(readFileSync("registry.json"))
  registry.items.find((item) => item.name === "account-server").dependencies.push("shared@1")
  const pkg = JSON.parse(readFileSync(`${app}/package.json`))
  for (const [path, value] of Object.entries({
    "registry/ui/effect-auth-ui/user-button-uicontext.ts": "changed",
    "registry/server/account/server.ts": "changed",
    "registry.json": JSON.stringify(registry),
    [`${app}/package.json`]: JSON.stringify({ ...pkg, type: "commonjs" }),
    "pnpm-lock.yaml": readFileSync("pnpm-lock.yaml", "utf8").replace(
      /(  apps\/example-uicontext:\n[\s\S]*?      vite:\n        specifier: .*\n        version: ).*/,
      "$1new",
    ),
  })) {
    const head = snapshot(previous, { [path]: value })
    assert.equal(changedUiContext(previous, head), true, path)
    previous = head
  }
})
