import { peerIssues } from "./pm-peers.mjs"
import { stripVTControlCharacters } from "node:util"
import { selection } from "./pm-cloud.mjs"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  appendFileSync,
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join } from "node:path"

export function checkTests(log) {
  const totals = [...stripVTControlCharacters(log).matchAll(/Tests\s+(\d+) passed/g)].map((m) =>
    Number(m[1]),
  )
  assert.equal(totals.length, 5)
  assert.ok(totals.reduce((a, b) => a + b, 0) >= 159)
}

export function diagnostic(phase, status, output) {
  if (
    status === 1 &&
    phase === "Docs" &&
    output.includes("Cannot find module '@bruits/satteri-linux-x64-gnu'")
  )
    return "Astro Satteri binding"
  if (
    status === 1 &&
    phase === "Registry" &&
    output.includes("Cannot find module '@effect-auth-ui/distribution/package.json'")
  )
    return "Nx distribution executor"
  return "command failed"
}

export function probe(manager, status, output, rejection) {
  if (status === 0) return manager === "bun" ? "incompatible" : "failed"
  return status === 1 && rejection.test(output) ? "pass" : "failed"
}

export function verdict(results) {
  if (results.includes("failed")) return "Benchmark failed — no parity established"
  return results.includes("incompatible") ? "No parity" : "Checks passed — parity not established"
}

export function bunManifest(root, { packages, catalog, catalogs, overrides }) {
  return {
    ...root,
    packageManager: "bun@1.4.5",
    devDependencies: {
      ...root.devDependencies,
      // Keep Astro's 0.6 provider separate from oxfmt 0.82's optional 0.5 peer.
      "@astrojs/compiler-rs": "0.5.3",
      "@effect-auth-ui/distribution": "workspace:*",
    },
    trustedDependencies: [],
    overrides,
    workspaces: { packages, catalog, catalogs },
  }
}

// Nx otherwise delegates inferred package scripts to the detected package manager.
export function nodeProject(cwd, { scripts, nx }, runtime = "node") {
  assert.ok(["node", "bun"].includes(runtime))
  const playground = cwd === "apps/playground"
  const typecheck = "effect-tsgo tsc@7.0.2 -p tsconfig.json"
  const expected = {
    build: playground
      ? "vite build"
      : "tsc -p tsconfig.build.json && node ../../scripts/package-license.mjs",
    typecheck: playground
      ? `${typecheck} && effect-tsgo tsc@7.0.2 -p src/web/tsconfig.json`
      : typecheck,
    test: playground
      ? "vitest run --configLoader native test/ src/web/"
      : "vitest run --config ../vitest.config.mjs --configLoader native test/",
  }
  for (const [name, script] of Object.entries(expected)) {
    assert.equal(scripts[name], script)
    const command = script
      .replace(/^tsc /, "node node_modules/typescript/bin/tsc ")
      .replace(/^vite /, "node node_modules/vite/bin/vite.js ")
      .replace(
        /^vitest /,
        `${runtime === "bun" ? "parity-bun" : "node"} node_modules/vitest/vitest.mjs `,
      )
      .replaceAll("effect-tsgo ", "node ../../node_modules/@effect/tsgo/dist/effect-tsgo.cjs ")
    nx.targets[name] = {
      ...nx.targets[name],
      executor: "nx:run-commands",
      options: { cwd, command },
    }
  }
  if (cwd === "packages/core") {
    assert.equal(scripts.prepack, "pnpm build")
    scripts.prepack = nx.targets.build.options.command
  }
}

const read = (path) => readFileSync(path, "utf8")
const manifest = (dir) => JSON.parse(read(join(dir, "package.json")))
const save = (dir, pkg) => writeFileSync(join(dir, "package.json"), JSON.stringify(pkg))

function checkCatalogs(dir, config) {
  const seen = new Set()
  for (const folder of [".", ...globSync(config.packages, { cwd: dir })]) {
    const path = join(dir, folder)
    if (!existsSync(join(path, "package.json"))) continue
    const pkg = manifest(path)
    for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      if (!spec.startsWith("catalog:")) continue
      const key = spec.slice(8)
      const catalog = key ? config.catalogs[key] : config.catalog
      assert.equal(manifest(join(path, "node_modules", name)).version, catalog[name])
      seen.add(key)
    }
  }
  assert.deepEqual(seen, new Set(["", "effect"]))
}

// Inspect actual parent edges in the isolated store, not just override declarations.
function checkOverrides(dir, config, bun) {
  const store = join(dir, "node_modules", bun ? ".bun" : ".pnpm")
  for (const [selector, version] of Object.entries(config.overrides)) {
    const [parent, child] = selector.split(">")
    const [, name, from] = parent.match(/^(.+?)(?:@([0-9].*))?$/)
    let checked = 0
    for (const path of globSync(`*/node_modules/${name}`, { cwd: store })) {
      const installed = realpathSync(join(store, path))
      const current = manifest(installed).version
      if (!child) {
        assert.notEqual(current, from)
        if (current === version) checked++
      } else if (!from || current === from) {
        const modules = name.startsWith("@") ? dirname(dirname(installed)) : dirname(installed)
        const local = join(installed, "node_modules", child)
        assert.equal(manifest(existsSync(local) ? local : join(modules, child)).version, version)
        checked++
      }
    }
    assert.ok(checked > 0)
  }
}

function main() {
  const {
    MANAGER: pm,
    RUNNER_TEMP: temp,
    GITHUB_SHA: sha,
    GITHUB_STEP_SUMMARY: summary,
  } = process.env
  assert.ok(["bun", "pnpm"].includes(pm) && /^[a-f0-9]{40}$/.test(sha))
  const runtime = process.env.TEST_RUNTIME
  assert.ok(["pnpm-node", "pnpm-bun", "bun-node", "bun-bun"].includes(`${pm}-${runtime}`))
  const bun = pm === "bun"
  const version = bun ? "1.4.5" : "11.20.0"
  const base = mkdtempSync(join(temp, "parity-"))
  const tools = join(temp, "tools/node_modules")
  const manager = join(tools, bun ? "@oven/bun-linux-x64/bin/bun" : ".bin/pnpm")
  const yaml = createRequire(join(temp, "tools/package.json"))("yaml")
  const { satisfies } = createRequire(join(temp, "tools/package.json"))("semver")
  const checkPeers = (dir) => assert.deepEqual(peerIssues(dir, satisfies), [])
  const config = yaml.parse(read("pnpm-workspace.yaml"))
  const results = []
  const report = (line) => {
    console.log(line)
    appendFileSync(summary, line + "\n")
  }
  report(
    `## ${pm} ${version} · Vitest on ${runtime} · Node ${process.version} · ${sha}\n\nCheck | Result | Seconds\n---|---|---:`,
  )
  const start = performance.now()
  const seconds = (since) => ((performance.now() - since) / 1000).toFixed(2)
  function measure(label, fn) {
    const since = performance.now()
    let result = "failed"
    try {
      result = fn() ?? "pass"
    } catch (error) {
      // Report known incompatibilities explicitly; never print raw child output.
      if (error instanceof CommandFailure) {
        const reason = diagnostic(label, error.status, error.output)
        label += ` (exit ${error.status}: ${reason})`
        if (bun && reason !== "command failed") result = "incompatible"
      }
    }
    results.push(result)
    report(`${label} | ${result} | ${seconds(since)}`)
    return result !== "failed"
  }
  class CommandFailure extends Error {
    constructor(status, output) {
      super("Benchmark command failed")
      this.status = status
      this.output = output
    }
  }
  function run(cwd, cmd, args, rejection) {
    const executable = cmd === pm ? manager : process.execPath
    const { status, stdout, stderr, error } = spawnSync(executable, args, {
      cwd,
      env: { ...process.env, PATH: `${base}:${dirname(process.execPath)}:/usr/bin:/bin` },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    })
    if (error) throw error
    if (rejection) return probe(pm, status, stdout + stderr, rejection)
    if (status !== 0) throw new CommandFailure(status, stdout + stderr)
    return stdout.trim()
  }
  const strict = bun ? [] : ["--strict-peer-dependencies"]
  const fresh = bun ? [] : ["--no-frozen-lockfile"]
  const age = bun ? ["--minimum-release-age", "86400"] : []
  const install = ["install", "--ignore-scripts", ...strict]
  function fixture(name, dependencies) {
    const dir = join(base, name)
    mkdirSync(dir)
    save(dir, { private: true, dependencies })
    return dir
  }
  function benchmark() {
    // A fallback to a global script runner must not make a build pass.
    for (const name of ["bun", "bunx", "pnpm", "pnpx"]) {
      writeFileSync(join(base, name), "#!/bin/sh\nexit 126\n", { mode: 0o755 })
    }
    if (runtime === "bun") {
      const bin = join(tools, "@oven/bun-linux-x64/bin/bun")
      assert.equal(spawnSync(bin, ["--version"], { encoding: "utf8" }).stdout.trim(), "1.4.5")
      symlinkSync(bin, join(base, "parity-bun"))
    }
    if (!measure("Tool version", () => assert.equal(run(base, pm, ["--version"]), version))) return
    measure("Reject React 17 with react-dom 18", () => {
      const dir = fixture("peer", { react: "17.0.2", "react-dom": "18.2.0" })
      return run(
        dir,
        pm,
        [...install, ...fresh, ...age],
        /ERR_PNPM_PEER_DEP_ISSUES|error: .*peer dependency/i,
      )
    })
    if (
      bun &&
      !measure("Installed peer gate rejects React 17 with react-dom 18", () => {
        assert.deepEqual(peerIssues(join(base, "peer"), satisfies), [
          "react-dom requires react@^18.2.0; found 17.0.2",
        ])
      })
    )
      return
    measure("Reject package younger than 20 years", () => {
      const dependency = { "is-number": "7.0.0" }
      run(fixture("age-control", dependency), pm, [...install, ...fresh, ...age])
      const dir = fixture("age", dependency)
      writeFileSync(join(dir, "pnpm-workspace.yaml"), "minimumReleaseAge: 10512000\n")
      return run(
        dir,
        pm,
        [...install, ...fresh, ...(bun ? ["--minimum-release-age", "630720000"] : [])],
        /ERR_PNPM_MINIMUM_RELEASE_AGE|ERR_PNPM_NO_(?:MATURE_)?MATCHING_VERSION|no version matching|blocked by minimum release age|newer than the minimum release age/i,
      )
    })
    const source = join(base, "source")
    const lock = bun ? "bun.lock" : "pnpm-lock.yaml"
    if (
      !measure("Prepare workspace and lock", () => {
        cpSync(".", source, {
          recursive: true,
          filter: (path) =>
            ![".git", "node_modules", ".nx", ...(bun ? ["pnpm-lock.yaml"] : [])].includes(
              basename(path),
            ),
        })
        for (const cwd of [
          "packages/core",
          "packages/account",
          "packages/admin",
          "packages/organizations",
          "apps/playground",
        ]) {
          const dir = join(source, cwd)
          const pkg = manifest(dir)
          nodeProject(cwd, pkg, runtime)
          save(dir, pkg)
        }
        // Keep the native `astro build` target: pnpm's local Node launcher
        // also provides the virtual store lookup paths for native packages.
        if (bun) {
          // Starlight imports htmlToHast from this version. Expose the JS wrapper
          // to the prerenderer; let it resolve its own platform-specific binding.
          const app = join(source, "apps/docs")
          const pkg = manifest(app)
          assert.equal(pkg.devDependencies.satteri, undefined)
          pkg.devDependencies.satteri = "0.10.5"
          save(app, pkg)
          save(source, bunManifest(manifest(source), config))
          run(source, pm, [...install, "--lockfile-only", "--linker", "isolated", ...age])
        }
        assert.ok(read(join(source, lock)).length)
      })
    )
      return
    process.env.BUN_INSTALL_CACHE_DIR = join(base, "cache")
    const flags = bun
      ? ["--linker", "isolated", ...age]
      : [`--store-dir=${join(base, "store")}`, "--config.node-linker=isolated"]
    for (const mode of ["cold", "warm"]) {
      const dir = join(base, mode)
      cpSync(source, dir, { recursive: true, filter: (path) => !path.endsWith("/node_modules") })
      if (
        !measure(`${mode} frozen isolated install`, () => {
          run(dir, pm, [...install, "--frozen-lockfile", ...flags])
          assert.equal(read(join(dir, lock)), read(join(source, lock)))
        })
      )
        return
      if (bun && !measure(`${mode} installed peer check`, () => checkPeers(dir))) return
      if (mode === "cold") continue
      measure("Default and effect catalogs", () => checkCatalogs(dir, config))
      measure("Resolved overrides", () => checkOverrides(dir, config, bun))
      measure("Audit", () => {
        run(dir, pm, ["audit"])
      })
      if (!bun)
        measure("pnpm peers check", () => {
          run(dir, pm, ["peers", "check"])
        })

      const nx = (...args) => {
        const root = join(dir, "node_modules/nx")
        run(dir, "node", [join(root, manifest(root).bin.nx), ...args])
      }
      measure("Nx build, typecheck, test (uncached)", () => {
        const log = run(dir, "node", [
          join(dir, "node_modules/nx", manifest(join(dir, "node_modules/nx")).bin.nx),
          ...selection,
        ])
        checkTests(log)
      })
      measure("Docs", () => nx("run", "docs:build"))
      measure("Registry", () => {
        run(dir, "node", ["node_modules/typescript/bin/tsc", "-p", "packages/distribution"])
        const out = join(base, "registry")
        nx("run", "@effect-auth-ui/distribution:registry-build", "--", out)
        assert.equal(read(join(out, "registry.json")), read(join(dir, "registry.json")))
      })
      measure("Pack core and import in standalone Node consumer", () => {
        const core = join(dir, "packages/core")
        const consumer = fixture("consumer", {
          effect: manifest(core).devDependencies.effect,
          "@effect-auth-ui/core": `file:./effect-auth-ui-core-${manifest(core).version}.tgz`,
        })
        run(
          core,
          pm,
          bun
            ? ["pm", "pack", "--destination", consumer]
            : ["pack", "--pack-destination", consumer],
        )
        run(consumer, pm, [...install, ...fresh, ...age])
        if (bun) checkPeers(consumer)
        run(consumer, "node", [
          "--input-type=module",
          "-e",
          'await import("@effect-auth-ui/core/Identity")',
        ])
      })
    }
  }
  try {
    benchmark()
  } catch {
    results.push("failed")
  }
  report(`\n**${verdict(results)}** · ${seconds(start)} s elapsed · Keep pnpm`)
  if (results.includes("failed")) process.exitCode = 1
}

if (import.meta.main) main()
