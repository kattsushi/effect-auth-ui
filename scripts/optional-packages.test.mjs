// Run explicitly after workspace installation: node --test scripts/optional-packages.test.mjs
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

const root = resolve(import.meta.dirname, "..")
const manifest = async (path) =>
  JSON.parse(await readFile(resolve(root, path, "package.json"), "utf8"))
const features = ["admin", "organizations"]
const pnpm = (cwd, ...args) => execFileSync("pnpm", args, { cwd, stdio: "inherit" })

const install = async (dir, dependencies) => {
  const { packageManager } = await manifest(".")
  await writeFile(join(dir, "pnpm-workspace.yaml"), "autoInstallPeers: false\n")
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ private: true, type: "module", packageManager, dependencies }),
  )
  pnpm(
    dir,
    "install",
    // Only the disposable CI consumers need fresh resolution; they have no lockfile.
    ...(process.env.EAU_ONLINE_CONSUMERS === "1"
      ? ["--no-frozen-lockfile", "--registry=https://registry.npmjs.org/"]
      : ["--offline"]),
    "--strict-peer-dependencies",
    "--package-import-method=copy",
    "--ignore-scripts",
  )
  // Resolve from the consumer, never from the workspace or a bundled dependency.
  const probe = join(dir, "probe.mjs")
  await writeFile(
    probe,
    "export const load = (id) => import(id)\nexport const locate = (id) => import.meta.resolve(id)\n",
  )
  return import(pathToFileURL(probe))
}

// Follow local registry dependencies, preserving the relative imports consumers receive.
const materialize = async (dir, ...names) => {
  const { items } = JSON.parse(await readFile(join(root, "registry.json"), "utf8"))
  const seen = new Set()
  const copy = async (name) => {
    if (seen.has(name)) return
    seen.add(name)
    const item = items.find((entry) => entry.name === name)
    assert.ok(item, name)
    for (const dependency of item.registryDependencies ?? []) {
      const prefix = "@effect-auth-ui/"
      if (dependency.startsWith(prefix)) await copy(dependency.slice(prefix.length))
    }
    for (const { path, target } of item.files) {
      assert.match(target, /^~\/src\/(?:[\w-]+\/)*[\w-]+\.ts$/u)
      const file = join(dir, target.slice(2))
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, await readFile(join(root, path)), { flag: "wx" })
    }
  }
  for (const name of names) await copy(name)
}

const typecheck = (dir, ...files) => {
  execFileSync(
    join(root, "packages/core/node_modules/.bin/tsc"),
    [
      "--ignoreConfig",
      "--noEmit",
      "--allowImportingTsExtensions",
      "--strict",
      "--exactOptionalPropertyTypes",
      "--module",
      "nodenext",
      "--target",
      "esnext",
      ...files,
    ],
    { cwd: dir, stdio: "inherit" },
  )
}

test("every npm export loads and typechecks with only Effect and our packages", async () => {
  await using scratch = await mkdtempDisposable(join(tmpdir(), "eau-neutral-"))
  const dir = scratch.path
  const names = ["core", "account", ...features]
  const allowed = new Set(["effect", ...names.map((name) => `@effect-auth-ui/${name}`)])
  const dependencies = { effect: (await manifest("packages/core")).devDependencies.effect }
  const entries = []
  for (const name of names) {
    const folder = join(root, "packages", name)
    const pkg = await manifest(folder)
    pnpm(folder, "pack", "--pack-destination", dir)
    const archive = join(dir, `effect-auth-ui-${name}-${pkg.version}.tgz`)
    const unpack = (path) => execFileSync("tar", ["-xOf", archive, path], { encoding: "utf8" })
    const packed = JSON.parse(unpack("package/package.json"))
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      for (const dep of Object.keys(packed[field] ?? {})) {
        assert.ok(allowed.has(dep) || dep.startsWith("@effect/"), `${packed.name}: ${field}.${dep}`)
      }
    }
    const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split("\n")
    for (const file of files.filter((path) => /\.(?:js|d\.ts)$/u.test(path))) {
      assert.doesNotMatch(unpack(file), /@(?:yielded|qadi)\//u, `${name}: ${file}`)
    }
    dependencies[packed.name] = `file:${archive}`
    for (const key of Object.keys(packed.exports)) entries.push(packed.name + key.slice(1))
  }
  const { load, locate } = await install(dir, dependencies)
  for (const id of ["@yielded/auth", "@qadi/core"]) {
    assert.throws(() => locate(id), { code: "ERR_MODULE_NOT_FOUND" })
  }
  for (const entry of entries) await load(entry)
  await writeFile(
    join(dir, "all.ts"),
    entries.map((entry, i) => `import * as m${i} from "${entry}"; void m${i}`).join("\n"),
  )
  typecheck(dir, "all.ts")
})

test("packed core needs only Effect", async () => {
  await using scratch = await mkdtempDisposable(join(tmpdir(), "eau-core-"))
  const dir = scratch.path
  const { version, devDependencies, peerDependencies } = await manifest("packages/core")
  assert.deepEqual(Object.keys(peerDependencies), ["effect"])
  pnpm(join(root, "packages/core"), "pack", "--pack-destination", dir)
  const { load, locate } = await install(dir, {
    effect: devDependencies.effect,
    "@effect-auth-ui/core": `file:${join(dir, `effect-auth-ui-core-${version}.tgz`)}`,
  })
  for (const id of ["@yielded/auth", "@qadi/core", "@effect-auth-ui/account/Account"])
    assert.throws(() => locate(id), { code: "ERR_MODULE_NOT_FOUND" })
  const { SubjectId } = await load("@effect-auth-ui/core/Identity")
  assert.equal(SubjectId.make("actor"), "actor")
  await load("@effect-auth-ui/core/Authorization")
  await load("@effect-auth-ui/core/TransactionGuard")
  await writeFile(
    join(dir, "core.ts"),
    `import { SubjectId } from "@effect-auth-ui/core/Identity"
import { requirePermission } from "@effect-auth-ui/core/Authorization"
import { acquire } from "@effect-auth-ui/core/TransactionGuard"
void acquire
void requirePermission(SubjectId.make("actor"), { action: "read", scope: { _tag: "Global" } })`,
  )
  typecheck(dir, "core.ts")
})

test("packed feature consumers", async (t) => {
  await using scratch = await mkdtempDisposable(join(tmpdir(), "eau-consumers-"))
  const packages = {}
  for (const name of ["core", "account", ...features]) {
    const dir = join(root, "packages", name)
    const { version } = await manifest(dir)
    pnpm(dir, "pack", "--pack-destination", scratch.path)
    packages[name] = `file:${join(scratch.path, `effect-auth-ui-${name}-${version}.tgz`)}`
  }
  const { devDependencies: versions } = await manifest("packages/admin")
  const { version: qadiVersion } = await manifest("apps/playground/node_modules/@qadi/core")
  const { version: sqlite } = await manifest("apps/playground/node_modules/@effect/sql-sqlite-node")
  const { build } = await import(
    pathToFileURL(createRequire(join(root, "apps/playground/package.json")).resolve("vite"))
  )
  await t.test("standalone directory without authentication or policy providers", async () => {
    const dir = join(scratch.path, "directory")
    await mkdir(dir)
    const { load, locate } = await install(dir, {
      effect: versions.effect,
      "@effect-auth-ui/core": packages.core,
      "@effect-auth-ui/admin": packages.admin,
    })
    const directory = await load("@effect-auth-ui/admin/Directory")
    assert.equal(typeof directory.make, "function")
    for (const id of [
      "@effect-auth-ui/account/Account",
      "@yielded/auth",
      "@qadi/core",
      "@effect-auth-ui/authorization/Authorization",
    ])
      assert.throws(() => locate(id), { code: "ERR_MODULE_NOT_FOUND" })
    await materialize(dir, "admin-directory-server")
    await writeFile(
      join(dir, "directory.ts"),
      `import * as Directory from "@effect-auth-ui/admin/Directory"
import * as Effect from "effect/Effect"
import { SubjectId } from "@effect-auth-ui/core/Identity"
const users = Directory.make(Effect.succeed({ subjectId: SubjectId.make("actor") }), {
  search: () => Effect.succeed([]), find: () => Effect.succeed(null),
})
void users.searchUsers("")
// @ts-expect-error Directory-only installations do not implement revocation.
void users.revokeSession`,
    )
    typecheck(dir, "directory.ts", "src/auth/admin/directory.ts")
  })
  await t.test("organization operations without Account, Yielded or Qadi", async () => {
    const dir = join(scratch.path, "organizations-no-account")
    await mkdir(dir)
    const { load, locate } = await install(dir, {
      effect: versions.effect,
      "@effect-auth-ui/core": packages.core,
      "@effect-auth-ui/organizations": packages.organizations,
    })
    for (const id of [
      "@effect-auth-ui/account/Account",
      "@yielded/auth",
      "@qadi/core",
      "@effect-auth-ui/authorization/Authorization",
    ])
      assert.throws(() => locate(id), { code: "ERR_MODULE_NOT_FOUND" })
    const imports = []
    for (const feature of ["Membership", "Invitations", "Search", "RoleEditor", "Operations"]) {
      const id = `@effect-auth-ui/organizations/${feature}`
      assert.equal(typeof (await load(id)).make, "function")
      imports.push(`import { make as make${feature} } from "${id}"; void make${feature}`)
    }
    await writeFile(join(dir, "operations.ts"), imports.join("\n"))
    typecheck(dir, "operations.ts")
  })
  for (const variant of [
    "account",
    "admin",
    "organizations",
    "admin-qadi",
    "organizations-qadi",
    "both",
  ]) {
    await t.test(variant, async () => {
      const dir = join(scratch.path, variant)
      await mkdir(dir)
      const qadi = variant.endsWith("-qadi") || variant === "both"
      const selected = features.filter((name) => variant.startsWith(name) || variant === "both")
      const dependencies = {
        effect: versions.effect,
        "@yielded/auth": versions["@yielded/auth"],
        ...(variant === "account" ? { "@effect-auth-ui/account": packages.account } : {}),
      }
      if (selected.length) dependencies["@effect-auth-ui/core"] = packages.core
      for (const name of selected) dependencies[`@effect-auth-ui/${name}`] = packages[name]
      if (qadi)
        Object.assign(dependencies, {
          "@qadi/core": qadiVersion,
          "@effect/sql-sqlite-node": sqlite,
        })
      const { load, locate } = await install(dir, dependencies)
      if (variant === "account") {
        await materialize(dir, "account", "account-server", "mutation-http")
        const server = await load("./src/auth/account/mail.ts")
        assert.equal("verifyExistingEmail" in server, false)
        assert.equal("make" in (await load("@effect-auth-ui/account/AccountClient")), false)
        assert.equal(typeof server.verificationRenderer, "function")
        const mutations = await load("./src/auth/account/mutation-http.ts")
        assert.equal(typeof mutations.post, "function")
        // Only the external UiContext controls are declarations. The client imports
        // localization types from the real component, but never renders it here.
        const controls = join(dir, "src/ui/uicontext/components")
        await mkdir(controls, { recursive: true })
        await writeFile(
          join(controls, "Button.ts"),
          `import type * as Html from "effect/ui/html/Html"
export declare function Button<M>(h: Html.H<M>, options: object): ReturnType<Html.H<M>["button"]["class"]>`,
        )
        await writeFile(
          join(controls, "FormControls.ts"),
          `import type * as Html from "effect/ui/html/Html"
export declare function Input<M>(h: Html.H<M>): Html.H<M>["input"]`,
        )
        await writeFile(
          join(dir, "profile.ts"),
          `import { makeAccountClient } from "./src/ui/auth/account/client.ts"
import { makeProfile, fields } from "./src/ui/auth/account/profile.ts"
import { Http, Password } from "@yielded/auth"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { makeAccountServer, verifyExistingEmail } from "./src/auth/account/server.ts"
const profile = makeProfile("custom", {
  registration: Schema.Struct({ company: Schema.NonEmptyString }),
  claims: Schema.Struct({ contact: fields.claims.fields.email }),
})
const origin = "https://example.test"
const client = makeAccountClient(profile, { baseUrl: origin })
const { account, sessions } = makeAccountServer(profile, { reset: Password.resetCode() })
Http.make(account, { origin }).routes()
verifyExistingEmail(account.sessions, {
  policy: sessions.policy,
  email: (claims) => {
    // @ts-expect-error Registration fields must not become session claims.
    void claims.company
    return claims.contact
  },
})
type Operations = Effect.Success<typeof client.operations>
type Registration = Parameters<Operations["register"]>[0]["registration"]
const valid: Registration = { company: "Studio" }
// @ts-expect-error The edited registration requires company.
const stale: Registration = {}
void [valid, stale]`,
        )
        typecheck(dir, "profile.ts", "src/ui/auth/account/mount.ts")
        const { makeAccountServer } = await load("./src/auth/account/server.ts")
        const { makeProfile } = await load("./src/ui/auth/account/profile.ts")
        const { Password } = await load("@yielded/auth")
        const profile = makeProfile("consumer")
        const { account } = makeAccountServer(profile, { reset: Password.resetCode() })
        assert.equal(account.contract, profile.AuthApi)
        assert.equal(
          Object.keys(account.contract.actions).some((key) => /reset/iu.test(key)),
          false,
        )
      }
      await materialize(dir, ...selected.map((name) => `${name}-server`))
      for (const name of features) {
        const id = `@effect-auth-ui/${name}`
        if (selected.includes(name)) {
          await load(id)
          assert.throws(() => locate(`${id}/Qadi`), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" })
          const operations = name === "admin" ? "Privileges" : "Operations"
          assert.equal(typeof (await load(`${id}/${operations}`)).make, "function")
          if (name === "organizations") {
            const mail = await load("./src/auth/organizations/invitation-mail.ts")
            assert.equal(typeof mail.message, "function")
            assert.equal(typeof mail.notify, "function")
          }
          const http = await load(`./src/auth/${name}/http.ts`)
          assert.equal(typeof http.routes, "function")
        } else assert.throws(() => locate(id), { code: "ERR_MODULE_NOT_FOUND" })
      }
      if (!qadi && selected.length) {
        // Runtime imports alone miss optional peers leaked by declaration files.
        await writeFile(
          join(dir, "http.ts"),
          `import { routes } from "./src/auth/${variant}/http.ts"; void routes
import { make } from "@effect-auth-ui/${variant}/${variant === "admin" ? "Privileges" : "Operations"}"; void make`,
        )
        typecheck(dir, "http.ts")
      }
      assert.throws(() => locate("@effect-auth-ui/authorization/Authorization"), {
        code: "ERR_MODULE_NOT_FOUND",
      })
      if (!qadi) {
        assert.throws(() => locate("@qadi/core"), { code: "ERR_MODULE_NOT_FOUND" })
      } else {
        typecheck(dir, ...selected.map((name) => `src/auth/${name}/routes.ts`))
        const Effect = await load("effect/Effect")
        const { SqliteClient } = await load("@effect/sql-sqlite-node")
        const SqlClient = await load("effect/sql/SqlClient")
        const initializers = []
        if (selected.includes("admin"))
          initializers.push((await load("./src/auth/admin/privileges.ts")).initializePrivileges)
        if (selected.includes("organizations"))
          initializers.push(
            (await load("./src/auth/organizations/routes.ts")).initializeOrganizations,
          )
        const rows = await Effect.runPromise(
          Effect.gen(function* () {
            for (const initialize of initializers) yield* initialize
            const sql = yield* SqlClient.SqlClient
            return yield* sql`SELECT name FROM sqlite_schema WHERE type = 'table'`
          }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
        )
        const names = rows.map((row) => row.name)
        assert.equal(names.includes("eau_global_admins"), selected.includes("admin"))
        for (const table of ["eau_organizations", "eau_invitations", "eau_role_policies"])
          assert.equal(names.includes(table), selected.includes("organizations"), table)
      }
      if (variant === "organizations" || variant === "organizations-qadi") {
        const capabilities = ["Membership", "Invitations", "RoleEditor", "Search"]
        const imports = []
        for (const feature of capabilities) {
          const prefix = "@effect-auth-ui/organizations/"
          const http = `./src/auth/organizations/http-${feature === "RoleEditor" ? "role-editor" : feature.toLowerCase()}.ts`
          assert.equal(typeof (await load(http)).routes, "function")
          imports.push(
            `import { routes as routes${feature} } from "${http}"; void routes${feature}`,
          )
          if (qadi) {
            const id = prefix + feature
            assert.equal(typeof (await load(id)).make, "function")
            imports.push(`import { make as make${feature} } from "${id}"; void make${feature}`)
          }
        }
        await writeFile(join(dir, "capabilities.ts"), imports.join("\n"))
        typecheck(dir, "capabilities.ts")
      }
      if (variant === "organizations-qadi") {
        const entry = join(dir, "membership.mjs")
        await writeFile(
          entry,
          `export { make } from "@effect-auth-ui/organizations/Membership"
export { routes } from "./src/auth/organizations/http-membership.ts"`,
        )
        const output = await build({
          root: dir,
          configFile: false,
          envFile: false,
          logLevel: "error",
          build: { write: false, minify: false, lib: { entry, formats: ["es"] } },
        })
        const modules = [output]
          .flat()
          .flatMap((o) => o.output)
          .filter((o) => o.type === "chunk")
          .flatMap((chunk) => Object.keys(chunk.modules))
          .map((path) => path.replaceAll("\\", "/"))
          .filter(
            (path) =>
              path.includes("/@effect-auth-ui/organizations/dist/") ||
              path.includes("/src/auth/organizations/"),
          )
          .map((path) => path.split("/").at(-1))
        for (const name of ["Membership.js", "http-membership.ts"])
          assert.ok(modules.includes(name), name)
        for (const name of modules)
          assert.doesNotMatch(
            name,
            /^(?:Http)?(?:Invitations|Search|RoleEditor|Operations|Qadi|pending|InvitationMail)\.js$|^Http\.js$|^(?:http(?:-(?:invitations|search|role-editor))?|invitation-mail)\.ts$/u,
          )
      }
      const input = join(dir, "entry.mjs")
      const source = selected.map((name) => {
        if (qadi) {
          const binding = name === "admin" ? "privileges" : "membership"
          return `import * as ${name} from "./src/auth/${name}/${binding}.ts"; console.log(${name})`
        }
        const symbol = name === "admin" ? "make" : "Membership"
        return `import { ${symbol} } from "@effect-auth-ui/${name}"; console.log(${symbol})`
      })
      if (variant === "account")
        source.push(
          'import { makeAccountClient } from "./src/ui/auth/account/client.ts"; console.log(makeAccountClient)',
        )
      await writeFile(input, source.join("\n"))
      const output = await build({
        root: dir,
        configFile: false,
        envFile: false,
        logLevel: "error",
        build: { write: false, minify: false, rolldownOptions: { input } },
      })
      const modules = [output]
        .flat()
        .flatMap((o) => o.output)
        .filter((o) => o.type === "chunk")
        .flatMap((c) => Object.entries(c.modules))
        .filter(([, m]) => m.renderedLength > 0)
        .map(([id]) => id.replaceAll("\\", "/"))
      if (variant === "account") {
        assert.ok(modules.some((id) => id.endsWith("/account/dist/AccountClient.js")))
        for (const id of modules)
          assert.doesNotMatch(
            id,
            /\/src\/auth\/account\/|(?:AccountServer|MutationHttp)\.js|@yielded\/auth-persistence|@effect\/sql-sqlite|node:/u,
          )
      }
      for (const name of [...features, "authorization"])
        assert.equal(
          modules.some((id) => id.includes(`/@effect-auth-ui/${name}/dist/`)),
          selected.includes(name),
          name,
        )
      assert.equal(
        modules.some((id) => id.includes("/@qadi/core/")),
        qadi,
      )
    })
  }
})
