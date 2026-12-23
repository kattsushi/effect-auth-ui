import assert from "node:assert/strict"
import { test } from "node:test"
import { readFileSync } from "node:fs"
import { probe, verdict, bunManifest, diagnostic, nodeProject } from "./pm-parity.mjs"

const manifest = (cwd) =>
  JSON.parse(readFileSync(new URL(`../${cwd}/package.json`, import.meta.url)))

const peers = /ERR_PNPM_PEER_DEP_ISSUES/
test("only a policy rejection counts, never a transport failure or signal", () => {
  assert.equal(probe("pnpm", 1, "ERR_PNPM_PEER_DEP_ISSUES", peers), "pass")
  assert.equal(probe("bun", 1, "network unavailable", peers), "failed")
  assert.equal(probe("bun", null, "", peers), "failed")
  assert.equal(probe("pnpm", 0, "", peers), "failed")
  assert.equal(probe("bun", 0, "warning", peers), "incompatible")
})

test("a measured gap is not a green parity claim or a substitute for completing checks", () => {
  assert.equal(verdict(["pass"]), "Checks passed — parity not established")
  assert.equal(verdict(["pass", "incompatible"]), "No parity")
  assert.equal(verdict(["incompatible", "failed"]), "Benchmark failed — no parity established")
})

test("Bun copy keeps named and default catalogs and scoped overrides without trusting builds", () => {
  const config = {
    packages: ["apps/*"],
    catalog: { ts: "6" },
    catalogs: { effect: { ts: "7" } },
    overrides: { "a>b": "1" },
    allowBuilds: { nx: false },
  }
  const root = {
    packageManager: "pnpm@11.20.0",
    private: true,
    devDependencies: { nx: "catalog:" },
  }
  assert.deepEqual(bunManifest(root, config), {
    private: true,
    packageManager: "bun@1.4.5",
    devDependencies: {
      nx: "catalog:",
      "@astrojs/compiler-rs": "0.5.3",
      "@effect-auth-ui/distribution": "workspace:*",
    },
    trustedDependencies: [],
    overrides: config.overrides,
    workspaces: { packages: config.packages, catalog: config.catalog, catalogs: config.catalogs },
  })
  assert.equal(root.packageManager, "pnpm@11.20.0")
  assert.deepEqual(root.devDependencies, { nx: "catalog:" })
})

test("Nx and prepack run Core's actual commands under Node without package scripts", () => {
  const pkg = manifest("packages/core")
  nodeProject("packages/core", pkg)
  for (const name of ["account", "admin", "organizations"]) {
    const cwd = `packages/${name}`
    const library = manifest(cwd)
    nodeProject(cwd, library)
    assert.equal(library.nx.targets.build.options.cwd, cwd)
    assert.equal(library.nx.targets.build.options.command, pkg.scripts.prepack)
  }
  const { build, test, typecheck } = pkg.nx.targets
  assert.equal(build.executor, "nx:run-commands")
  assert.equal(build.options.cwd, "packages/core")
  assert.equal(
    build.options.command,
    "node node_modules/typescript/bin/tsc -p tsconfig.build.json && node ../../scripts/package-license.mjs",
  )
  assert.equal(pkg.scripts.prepack, build.options.command)
  assert.deepEqual(test.dependsOn, ["build"])
  assert.equal(
    test.options.command,
    "node node_modules/vitest/vitest.mjs run --config ../vitest.config.mjs --configLoader native test/",
  )
  assert.equal(
    typecheck.options.command,
    "node ../../node_modules/@effect/tsgo/dist/effect-tsgo.cjs tsc@7.0.2 -p tsconfig.json",
  )
})

test("playground runs both typechecks under Node and rejects script drift", () => {
  const pkg = manifest("apps/playground")
  const inputs = pkg.nx.targets.build.inputs
  nodeProject("apps/playground", pkg)
  assert.deepEqual(pkg.nx.targets.build.inputs, inputs)
  assert.equal(pkg.nx.targets.build.options.command, "node node_modules/vite/bin/vite.js build")
  const cli = "node ../../node_modules/@effect/tsgo/dist/effect-tsgo.cjs tsc@7.0.2 -p"
  assert.equal(
    pkg.nx.targets.typecheck.options.command,
    `${cli} tsconfig.json && ${cli} src/web/tsconfig.json`,
  )
  pkg.scripts.build += " && bun run build"
  assert.throws(() => nodeProject("apps/playground", pkg), assert.AssertionError)
})

test("report the observed failure without exposing child logs", () => {
  for (const [phase, detail, expected] of [
    ["Docs", "Cannot find module '@bruits/satteri-linux-x64-gnu'", "Astro Satteri binding"],
    [
      "Registry",
      "Cannot find module '@effect-auth-ui/distribution/package.json'",
      "Nx distribution executor",
    ],
  ]) {
    assert.equal(diagnostic(phase, 1, detail), expected)
    assert.equal(diagnostic(phase, 1, "unrelated error"), "command failed")
    assert.equal(diagnostic(phase, null, detail), "command failed")
  }
})

test("only Vitest changes runtime in the hybrid lanes", () => {
  for (const cwd of ["packages/core", "apps/playground"]) {
    const a = manifest(cwd),
      b = manifest(cwd)
    nodeProject(cwd, a)
    nodeProject(cwd, b, "bun")
    const cmd = b.nx.targets.test.options.command
    assert.ok(cmd.startsWith("parity-bun node_modules/vitest/vitest.mjs "))
    b.nx.targets.test.options.command = cmd.replace("parity-bun ", "node ")
    assert.deepEqual(a, b)
  }
})

test("remote cache proof excludes local, partial, duplicate and unreported results", async () => {
  const { evidence, configure } = await import("./pm-cloud.mjs")
  const tasks = [
    "@effect-auth-ui/core",
    "@effect-auth-ui/account",
    "@effect-auth-ui/admin",
    "@effect-auth-ui/organizations",
    "playground",
  ].flatMap((p) => ["build", "typecheck", "test"].map((t) => `> nx run ${p}:${t}`))
  const cold = tasks.join("\n") + "\nCache: 0/15 hit (0%)"
  const warm = tasks.map((t) => t + "  [remote cache]").join("\n") + "\nCache: 15/15 hit (100%)"
  evidence(cold, "cold")
  evidence(warm, "warm")
  for (const bad of [
    cold,
    "",
    warm.replace("remote", "local"),
    warm.replace("15/15", "14/15"),
    warm.replace("core:build", "core:test"),
    warm + "\n" + tasks[0],
  ])
    assert.throws(() => evidence(bad, "warm"))
  assert.throws(() => evidence(warm, "cold"))
  const cfg = { nxCloudId: "a".repeat(24), namedInputs: { shared: ["original"] } }
  for (const id of ["", cfg.nxCloudId, "bad"])
    assert.throws(() => configure(cfg, id, "123-1-pnpm-node"))
  const updated = configure(cfg, "b".repeat(24), "123-1-pnpm-node")
  assert.equal(updated.nxCloudId, "b".repeat(24))
  assert.ok(updated.namedInputs.shared.includes("original"))
  assert.ok(updated.namedInputs.shared.includes("{workspaceRoot}/bun.lock"))
})

test("validate all five Vitest reports with and without ANSI styling", async () => {
  const { checkTests } = await import("./pm-parity.mjs")
  const logs = [7, 7, 18, 41, 86].map((n) => `Tests  \x1b[32m${n} passed\x1b[39m (${n})`)
  checkTests(logs.join("\n"))
  checkTests(logs.map((l) => l.replaceAll(/\x1b\[\d+m/g, "")).join("\n"))
  assert.throws(() => checkTests(logs.slice(1).join("\n")))
  assert.throws(() => checkTests(logs.join("\n").replace("86 passed", "85 passed")))
})

test("Bun with Node retains the Astro compiler and supplies the formatter peer separately", async () => {
  const { configure } = await import("./pm-cloud.mjs")
  const root = bunManifest({ devDependencies: { oxfmt: "catalog:" } }, { packages: [] })
  assert.equal(root.devDependencies["@astrojs/compiler-rs"], "0.5.3")
  assert.ok(
    configure(
      { nxCloudId: "a".repeat(24), namedInputs: { shared: [] } },
      "b".repeat(24),
      "123-1-bun-node",
    ),
  )
})

test("walk installed workspace and transitive contexts, including optional peers when present", async (t) => {
  const { peerIssues } = await import("./pm-peers.mjs")
  const { mkdirSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const dir = mkdtempSync(join(tmpdir(), "installed-peers-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function pkg(path, data) {
    mkdirSync(join(dir, path), { recursive: true })
    writeFileSync(join(dir, path, "package.json"), JSON.stringify(data))
  }
  pkg(".", { workspaces: { packages: ["apps/*"] } })
  pkg("apps/site", { devDependencies: { a: "1", b: "1" } })
  const check = () => peerIssues(dir, (v, r) => v === r)
  assert.throws(check, /Missing dependency/)
  for (const name of ["a", "b"]) {
    const d = `node_modules/${name}`
    pkg(d, { name, dependencies: { plugin: "1" } })
    pkg(`${d}/node_modules/plugin`, {
      name: "plugin",
      peerDependencies: { host: "2.0.0", "@scope/opt": "1.0.0" },
      peerDependenciesMeta: { "@scope/opt": { optional: true } },
    })
  }
  pkg("node_modules/a/node_modules/host", { version: "2.0.0" })
  assert.deepEqual(check(), ["plugin requires host@2.0.0; found missing"])
  pkg("node_modules/b/node_modules/host", { version: "1.0.0" })
  assert.deepEqual(check(), ["plugin requires host@2.0.0; found 1.0.0"])
  pkg("node_modules/b/node_modules/host", { version: "2.0.0" })
  assert.deepEqual(check(), [])
  pkg("node_modules/@scope/opt", { version: "2.0.0" })
  assert.equal(check().length, 2)
  pkg("node_modules/@scope/opt", { version: "1.0.0" })
  symlinkSync(join(dir, "node_modules/a"), join(dir, "node_modules/a/node_modules/loop"))
  pkg("node_modules/a", { name: "a", dependencies: { plugin: "1", loop: "1" } })
  assert.deepEqual(check(), [])
})

test("reject manifests outside the isolated installation", async (t) => {
  const { peerIssues } = await import("./pm-peers.mjs")
  const { mkdirSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const dir = mkdtempSync(join(tmpdir(), "workspace-peer-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, "root")
  mkdirSync(join(root, "apps"), { recursive: true })
  writeFileSync(join(dir, "package.json"), "{}")
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ workspaces: { packages: ["apps/*"] } }),
  )
  symlinkSync(dir, join(root, "apps/site"), "dir")
  assert.throws(() => peerIssues(root, () => true), /escapes the isolated installation/)
})
