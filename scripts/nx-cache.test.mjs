import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { matchesGlob, relative, resolve, dirname, join } from "node:path"
import test from "node:test"

const json = (path) => JSON.parse(readFileSync(path, "utf8"))
const nx = json("nx.json")
const libraries = ["core", "admin", "account", "organizations"]
const defaults = nx.targetDefaults

test("full checks use Nx for all libraries without requiring installed examples", () => {
  assert.equal(nx.defaultBase, "master")
  const { scripts } = json("package.json")
  assert.ok(
    scripts.check.includes(
      `nx run-many -t check --projects=${libraries.map((name) => `@effect-auth-ui/${name}`).join(",")}`,
    ),
  )
  assert.doesNotMatch(scripts.check, /example-/)
  assert.deepEqual(defaults.build.dependsOn, ["^build"])
  assert.deepEqual(defaults.build.outputs, ["{projectRoot}/dist"])
  for (const name of libraries) {
    const { scripts, nx: project } = json(`packages/${name}/package.json`)
    assert.match(scripts.typecheck, /effect-tsgo tsc@7\.0\.2 -p tsconfig\.json/)
    assert.equal(project.targets.check.executor, "nx:noop")
    assert.deepEqual(defaults.check.dependsOn, ["typecheck", "test"])
    for (const target of ["typecheck", "test"]) {
      assert.deepEqual(project.targets[target].dependsOn, ["build"])
      assert.equal(defaults[target].cache, true)
    }
  }
})

test("library checks track editable adapters and the selected database backend", () => {
  for (const env of ["EAU_TEST_PG_SOCKET_DIR", "EAU_TEST_PG_DRIVER_DIR"]) {
    assert.ok(
      defaults.test.inputs.some((input) => input.env === env),
      env,
    )
  }
  for (const target of ["typecheck", "test"]) {
    assert.ok(defaults[target].inputs.includes("registry"))
  }
})

test("shared tooling and registry changes invalidate cached consumers", () => {
  for (const file of ["scripts/package-license.mjs", "packages/vitest.config.mjs"]) {
    assert.ok(nx.namedInputs.shared.includes(`{workspaceRoot}/${file}`), file)
  }
  const playground = json("apps/playground/package.json").nx
  for (const target of ["build", "test", "typecheck"]) {
    assert.ok(defaults[target].dependsOn.includes("^build"))
    assert.ok(playground.targets[target].inputs.includes("registry"))
  }
  assert.ok(nx.namedInputs.registry.includes("{workspaceRoot}/registry/**/*"))
  assert.equal(json("packages/distribution/project.json").targets["registry-build"].cache, false)
})

test("selectable checks preserve app coverage and global checks", () => {
  const { scripts } = json("package.json")
  assert.equal(
    scripts["check:global"],
    "pnpm check:conventions && pnpm lint && pnpm format:check && node --test scripts/bootstrap-admin.test.mjs scripts/nx-cache.test.mjs",
  )
  for (const app of ["docs", "playground"]) {
    const target = json(`apps/${app}/project.json`).targets["ci-check"]
    assert.equal(target.executor, "nx:noop")
    assert.deepEqual(target.dependsOn, app === "docs" ? ["typecheck"] : ["typecheck", "test"])
  }
  // Playground overrides test.inputs in package.json, so targetDefaults alone aren't enough.
  for (const env of ["EAU_TEST_PG_SOCKET_DIR", "EAU_TEST_PG_DRIVER_DIR"]) {
    assert.ok(nx.namedInputs.shared.some((input) => input.env === env))
  }
})

test("docs hash every external raw import, including account mail", () => {
  const sources = new Set()
  for (const file of globSync("apps/docs/src/**/*.astro")) {
    for (const [, path] of readFileSync(file, "utf8").matchAll(/from "([^"?]+)\?raw"/g)) {
      const source = relative(process.cwd(), resolve(dirname(file), path))
      if (!source.startsWith("apps/docs/")) sources.add(source)
    }
  }
  assert.ok(sources.has("registry/server/account/mail.ts"))
  const { targets, namedInputs } = json("apps/docs/project.json")
  for (const target of ["build", "typecheck"]) {
    const patterns = targets[target].inputs
      .flatMap((name) => namedInputs?.[name] ?? [name])
      .flatMap((name) => nx.namedInputs[name] ?? [name])
      .filter((input) => typeof input === "string")
    for (const source of sources) {
      assert.ok(
        patterns.some((pattern) => matchesGlob(source, pattern.replace("{workspaceRoot}/", ""))),
        `${target}: ${source}`,
      )
    }
  }
})

test("installed examples retain their ignored-source runtime inputs", () => {
  for (const name of ["example-uicontext", "example-effectcn"]) {
    const project = json(`apps/${name}/package.json`).nx
    for (const target of ["build", "typecheck"]) {
      assert.ok(project.targets[target].inputs.includes("consumer"))
    }
    assert.ok(
      project.namedInputs.consumer.some(
        (input) => input.runtime === `node scripts/example-inputs.mjs ${name}`,
      ),
    )
  }
})

const variants = ["effectcn", "uicontext"]
function plan(previous = {}) {
  const result = spawnSync(
    "node_modules/.bin/nx",
    ["run-many", "-t", "deployment-plan", "--outputStyle=static"],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        NX_DAEMON: "false",
        NX_NO_CLOUD: "true",
        FORCE_COLOR: "0",
        EAU_PREVIOUS_EFFECTCN: previous.effectcn ?? "",
        EAU_PREVIOUS_UICONTEXT: previous.uicontext ?? "",
      },
    },
  )
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const records = result.stdout
    .split("\n")
    .filter((line) => line.startsWith('{"example":'))
    .map((line) => JSON.parse(line))
  assert.deepEqual(records.map((x) => x.example).sort(), variants, result.stdout)
  return records
}

test("first deployment selects both, subsequent decisions use each example's last success", () => {
  const first = plan()
  assert.ok(first.every((x) => x.deploy && x.hash))
  const previous = Object.fromEntries(first.map((x) => [x.example, x.hash]))
  assert.ok(plan(previous).every((x) => !x.deploy))
  assert.deepEqual(
    plan({ ...previous, effectcn: "0" })
      .filter((x) => x.deploy)
      .map((x) => x.example),
    ["effectcn"],
  )
})

test("registry input follows transitive files and consumed entries, not unrelated metadata or release stamps", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "eau-selection-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const file of [
    "registry",
    ...variants.map((v) => `apps/example-${v}/package.json`),
    ...libraries.map((n) => `packages/${n}/package.json`),
  ])
    cpSync(file, join(dir, file), {
      recursive: true,
      filter: (src) => !src.endsWith("node_modules"),
    })
  const source = json("registry.json")
  const input = (variant) => {
    writeFileSync(join(dir, "registry.json"), JSON.stringify(source))
    const r = spawnSync(
      process.execPath,
      [resolve("scripts/example-registry-inputs.mjs"), variant],
      { encoding: "utf8", cwd: dir },
    )
    assert.equal(r.status, 0, r.stderr)
    return r.stdout
  }
  const hashes = () => variants.map(input)
  const initial = hashes()
  source.items.find((i) => i.name === "effectcn/user-button").title = "Changed metadata"
  for (const item of source.items)
    if (item.dependencies)
      item.dependencies = item.dependencies.map((x) =>
        x.replace(/(@effect-auth-ui\/[^@]+)@.+/, "$1@0.1.0-beta.1.dev.999"),
      )
  assert.deepEqual(hashes(), initial)
  source.items
    .find((i) => i.name === "effectcn/user-button")
    .registryDependencies.push("@effectcn/extra")
  const next = hashes()
  assert.notEqual(next[0], initial[0])
  assert.equal(next[1], initial[1])
  source.items.find((i) => i.name === "account-server").dependencies.push("shared@1.0.0")
  const shared = hashes()
  assert.ok(shared.every((x, i) => x !== next[i]))
  writeFileSync(join(dir, "registry/ui/effect-auth-ui/user-button-uicontext.ts"), "// changed")
  const ui = hashes()
  assert.equal(ui[0], shared[0])
  assert.notEqual(ui[1], shared[1])
  writeFileSync(join(dir, "registry/server/account/server.ts"), "// shared")
  assert.ok(hashes().every((x, i) => x !== ui[i]))
})

test("deployment plans cover each application's workspace and external build/runtime dependencies", () => {
  for (const variant of variants) {
    const app = json(`apps/example-${variant}/package.json`)
    const target = app.nx.targets["deployment-plan"]
    assert.equal(target.cache, false)
    const external = target.inputs.find((input) => input.externalDependencies).externalDependencies
    const dependencies = Object.keys({ ...app.dependencies, ...app.devDependencies })
    assert.deepEqual(
      external.toSorted(),
      dependencies
        .filter(
          (name) =>
            !name.startsWith("@effect-auth-ui/") &&
            !["@playwright/test", "@types/node", "typescript"].includes(name),
        )
        .sort(),
    )
    assert.deepEqual(
      dependencies.filter((name) => name.startsWith("@effect-auth-ui/")).sort(),
      libraries.map((name) => `@effect-auth-ui/${name}`).sort(),
    )
  }
})

test("demo selection includes the shared gateway, runtime, SQL driver and only its own entry", () => {
  const shared = json("nx.json").namedInputs.exampleDeployment
  for (const input of [
    "infra/demo/**/*.ts",
    "infra/workers/runtime.ts",
    "infra/workers/demo-challenge.js",
  ])
    assert.ok(shared.includes(`{workspaceRoot}/${input}`))
  assert.ok(shared.some((input) => input.externalDependencies?.includes("@effect/sql-sqlite-do")))
  for (const app of variants) {
    const inputs = json(`apps/example-${app}/package.json`).nx.targets["deployment-plan"].inputs
    assert.ok(inputs.includes(`{workspaceRoot}/infra/workers/${app}.ts`))
  }
})
