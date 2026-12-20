import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import { matchesGlob, relative, resolve, dirname } from "node:path"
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
