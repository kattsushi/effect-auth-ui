// Run after pnpm build:demo. Requires public control registries and Playwright Chromium.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { cp, mkdir, mkdtempDisposable, readFile, realpath, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { promisify } from "node:util"

const root = resolve(import.meta.dirname, "..")
const cli = join(root, "packages/distribution/node_modules/.bin/shadcn")
const json = async (path) => JSON.parse(await readFile(path, "utf8"))
const save = (path, data) => writeFile(path, JSON.stringify(data))
const execute = promisify(execFile)
function run(cwd, command, ...args) {
  const result = execute(command, args, {
    cwd,
    timeout: 180_000,
    env: {
      ...process.env,
      NODE_TEST_CONTEXT: undefined,
      SHADCN_DISABLE_TELEMETRY: "1",
      pnpm_config_ignore_scripts: "true",
    },
  })

  if (command === cli) {
    let pending = ""
    const decline = (chunk) => {
      pending = pending.slice(-100) + chunk
      // The single customized file prompts once. Close the pipe after declining:
      // prompts can echo the question again and otherwise keep stdin alive in CI.
      if (!result.child.stdin.writableEnded && pending.includes("Would you like to overwrite?")) {
        result.child.stdin.end("n")
        pending = ""
      }
    }
    result.child.stdout.on("data", decline)
    result.child.stderr.on("data", decline)
  }
  return result
}

// Serve only known generated items, never the checkout or the tarball directory.
async function preview(dir) {
  const out = join(dir, "registry")
  await run(root, process.execPath, "packages/distribution/build-registry.ts", out)
  const { items } = await json(join(out, "registry.json"))
  const tarballs = new Map()
  for (const name of ["account", "admin", "core", "organizations"]) {
    const cwd = join(root, "packages", name)
    const pkg = await json(join(cwd, "package.json"))
    await run(cwd, "pnpm", "pack", "--pack-destination", dir)
    const file = `effect-auth-ui-${name}-${pkg.version}.tgz`
    tarballs.set(`${pkg.name}@${pkg.version}`, `file:${await realpath(join(dir, file))}`)
  }
  const documents = new Map()
  for (const { name } of items) {
    const item = await json(join(out, name + ".json"))
    item.dependencies = item.dependencies?.map((spec) => {
      if (!spec.startsWith("@effect-auth-ui/")) return spec
      assert.ok(tarballs.has(spec), `Missing local tarball for ${spec}`)
      return tarballs.get(spec)
    })
    documents.set(`/${name}.json`, JSON.stringify(item))
  }
  const server = createServer((request, response) => {
    const body = documents.get(request.url)
    response.writeHead(body ? 200 : 404, { "Content-Type": "application/json" }).end(body)
  })
  await new Promise((done, fail) => server.once("error", fail).listen(0, "127.0.0.1", done))
  return server
}

// Apply the documented TS6133 edits only to the two reviewed upstream revisions.
// Other revisions are left untouched and must pass the same strict typecheck.
async function strictImports(app) {
  for (const [component, token, digest] of [
    [
      "Avatar",
      ", type AvatarPresence",
      "91ee9883bf3da8a4a1a80d06d36e261c3a5a87003c82b9430c4867c383471fc6",
    ],
    ["Toast", ", localeSource", "7af8e54232b836f52bf485613a99e5f404ee69784bb0fc309c0c6975291ee275"],
  ]) {
    const path = join(app, `src/ui/uicontext/components/${component}.ts`)
    const source = await readFile(path, "utf8")
    if (createHash("sha256").update(source).digest("hex") === digest) {
      await writeFile(path, source.replace(token, ""))
    }
  }
}

// Copy only the application shell, not installed components, build outputs or local data.
async function host(dir, variant, registry) {
  const relative = `apps/example-${variant}`
  const app = join(dir, relative)
  const source = join(root, relative)
  await mkdir(app, { recursive: true })
  const pkg = await json(join(source, "package.json"))
  const { packageManager } = await json(join(root, "package.json"))
  const dependencies = {}
  for (const name of [
    "effect",
    "@effect/sql-sqlite-node",
    "@yielded/auth-persistence",
    "@stylexjs/stylex",
    "tailwind-merge",
  ]) {
    if (pkg.dependencies[name])
      dependencies[name] = (await json(join(source, "node_modules", name, "package.json"))).version
  }
  const devDependencies = {}
  for (const name of Object.keys(pkg.devDependencies)) {
    devDependencies[name] = (await json(join(source, "node_modules", name, "package.json"))).version
  }
  if (variant === "uicontext") devDependencies.unplugin = "2.3.11"
  await save(join(app, "package.json"), {
    private: true,
    type: "module",
    name: `external-${variant}`,
    packageManager,
    imports: pkg.imports,
    dependencies,
    devDependencies,
    scripts: {
      ...pkg.scripts,
      start: "vite build && node src/launch.ts",
      dev: "node src/launch.ts dev",
    },
  })
  await writeFile(
    join(app, "pnpm-workspace.yaml"),
    "autoInstallPeers: false\nstrictPeerDependencies: true\npackageImportMethod: copy\nignoreScripts: true\n",
  )
  const config = await json(join(source, "components.json"))
  config.registries["@effect-auth-ui"] = registry
  await save(join(app, "components.json"), config)
  const ts = await json(join(source, "tsconfig.json"))
  const { compilerOptions } = await json(join(source, ts.extends))
  delete ts.extends
  delete compilerOptions.plugins // Workspace-only language service plugin.
  ts.compilerOptions = { ...compilerOptions, ...ts.compilerOptions }
  await save(join(app, "tsconfig.json"), ts)
  const css = join(app, config.tailwind.css)
  await mkdir(dirname(css), { recursive: true })
  await writeFile(css, variant === "effectcn" ? '@import "tailwindcss";\n' : "")
  await writeFile(join(app, "index.html"), '<div id="app"></div>')
  await run(app, "pnpm", "install", "--no-frozen-lockfile", "--ignore-scripts")
  return app
}

test("external shadcn consumers install features incrementally and run their own backend", async (t) => {
  await using scratch = await mkdtempDisposable(join(tmpdir(), "eau-external-"))
  const dir = scratch.path
  assert.ok(!dir.startsWith(root + "/"), "Use a temporary directory outside the workspace")
  await using server = await preview(dir)
  const registry = `http://127.0.0.1:${server.address().port}/{name}.json`
  for (const file of [
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "scripts/bootstrap-admin.mjs",
    "scripts/build-notices.mjs",
    "scripts/standalone-examples.test.mjs",
  ]) {
    await cp(join(root, file), join(dir, file))
  }
  for (const variant of ["uicontext", "effectcn"]) {
    await t.test(variant, async () => {
      const app = await host(dir, variant, registry)
      const add = (...items) =>
        run(app, cli, "add", ...items.map((item) => `@effect-auth-ui/${item}`))
      const installed = async () =>
        Object.keys((await json(join(app, "package.json"))).dependencies)
          .filter(
            (name) =>
              name.startsWith("@effect-auth-ui/") ||
              name === "@qadi/core" ||
              name === "@yielded/auth",
          )
          .sort()
      await add(`${variant}/account-panel`)
      assert.deepEqual(await installed(), ["@effect-auth-ui/account", "@yielded/auth"])
      await assert.rejects(realpath(join(app, "src/auth")), { code: "ENOENT" })
      const entry = join(app, "src/ui/auth/account/profile.ts")
      const edited = (await readFile(entry, "utf8")) + "\n// Local customization\n"
      await writeFile(entry, edited)
      await add("account-server")
      await realpath(join(app, "src/auth/account/server.ts"))
      await add(`${variant}/organization-membership-panel`, "organization-membership-server")
      assert.deepEqual(await installed(), [
        "@effect-auth-ui/account",
        "@effect-auth-ui/core",
        "@effect-auth-ui/organizations",
        "@qadi/core",
        "@yielded/auth",
      ])
      const expansion = await add(`${variant}/organizations-full`)
      assert.match(expansion.stdout + expansion.stderr, /Would you like to overwrite\?/)
      assert.equal(await readFile(entry, "utf8"), edited)
      await add(`${variant}/admin-full`)
      await add(
        ...[
          "user-avatar",
          "user-button",
          "settings",
          "organization-switcher",
          "theme-switcher",
          "theme",
          "organization-tabs",
        ].map((name) => `${variant}/${name}`),
        "organization-membership-client",
        "localization",
        "account-es",
        "admin-es",
        "organizations-es",
      )
      assert.equal(await readFile(entry, "utf8"), edited)
      for (const name of ["account", "admin", "core", "organizations"]) {
        const base = join(app, "node_modules/@effect-auth-ui", name)
        assert.ok((await realpath(base)).startsWith(app + "/node_modules/"))
        const pkg = await json(join(base, "package.json"))
        assert.equal(
          pkg.version,
          (await json(join(root, "packages", name, "package.json"))).version,
        )
      }
      const { stdout } = await run(
        root,
        "git",
        "ls-files",
        "-z",
        `apps/example-${variant}/src`,
        `apps/example-${variant}/index.html`,
        `apps/example-${variant}/vite.config.ts`,
      )
      for (const file of stdout.split("\0").filter(Boolean)) {
        assert.doesNotMatch(file, /\/src\/(?:auth|ui)\//)
        await cp(join(root, file), join(dir, file))
      }
      if (variant === "uicontext") await strictImports(app)
      await run(app, "pnpm", "peers", "check")
      await run(app, "pnpm", "typecheck")
      await run(app, "pnpm", "build")
      // A nested node --test can exit successfully without discovering a test.
      const browser = await run(
        dir,
        process.execPath,
        "--test",
        "--test-reporter=tap",
        `--test-name-pattern=^${variant}:`,
        "scripts/standalone-examples.test.mjs",
      )
      assert.match(
        browser.stdout,
        new RegExp(`^ok 1 - ${variant}: local launchers and persistent HTTPS account$`, "m"),
      )
      assert.match(browser.stdout, /^# pass 1$/m)
    })
  }
})
