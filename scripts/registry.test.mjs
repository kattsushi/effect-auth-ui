import assert from "node:assert/strict"
import { execFile, spawnSync } from "node:child_process"
import { createServer } from "node:http"
import { promisify } from "node:util"
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const { version: beta } = JSON.parse(
  await readFile(new URL("../packages/core/package.json", import.meta.url), "utf8"),
)
const pin = (name) => `@effect-auth-ui/${name}@${beta}`

test("beta packages and registry dependencies stay synchronized", async () => {
  for (const name of ["core", "account", "admin", "organizations"]) {
    const file = new URL(`../packages/${name}/package.json`, import.meta.url)
    const pkg = JSON.parse(await readFile(file, "utf8"))
    assert.equal(pkg.name, `@effect-auth-ui/${name}`)
    assert.equal(pkg.version, beta, name)
    assert.equal(Object.hasOwn(pkg, "private"), false, name)
    assert.deepEqual(pkg.publishConfig, { access: "public" }, name)
    assert.ok(pkg.description?.trim(), name)
    if (name === "admin" || name === "organizations") {
      assert.equal(pkg.peerDependencies["@effect-auth-ui/core"], beta, name)
    }
  }
  const registry = JSON.parse(await readFile(new URL("../registry.json", import.meta.url), "utf8"))
  for (const item of registry.items) {
    for (const dep of item.dependencies ?? []) {
      if (dep.startsWith("@effect-auth-ui/")) {
        assert.ok(dep.endsWith(`@${beta}`), `${item.name}: ${dep}`)
      }
    }
  }
})

test("example install commands cover client and server imports in both hosts", async () => {
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8")
  const { items } = JSON.parse(await read("registry.json"))
  const recipe = (await read("apps/EXAMPLES.md"))
    .split("for variant in uicontext effectcn; do")[1]
    .split("done")[0]
  for (const variant of ["uicontext", "effectcn"]) {
    const targets = new Set()
    const visited = new Set()
    function visit(name) {
      if (visited.has(name)) return
      visited.add(name)
      const item = items.find((item) => item.name === name)
      assert.ok(item, name)
      for (const file of item.files ?? []) targets.add(file.target)
      for (const dep of item.registryDependencies ?? []) {
        if (dep.startsWith("@effect-auth-ui/")) visit(dep.slice("@effect-auth-ui/".length))
      }
    }
    for (const [, name] of recipe.matchAll(/@effect-auth-ui\/([\w$/-]+)/g))
      visit(name.replace("$variant", variant))
    for (const path of [
      "client",
      "profile",
      "spanish",
      "header",
      "backend/account",
      "backend/server",
      "backend/api",
      "backend/portable",
    ]) {
      const source = await read(`apps/example-${variant}/src/${path}.ts`)
      for (const [, local] of source.matchAll(/from "\.\.?\/((?:ui\/)?auth\/[^"]+)"/g)) {
        assert.ok(targets.has(`~/src/${local}`), `${variant}: ${path} needs ${local}`)
      }
    }
  }
})

const build = fileURLToPath(new URL("../packages/distribution/build-registry.ts", import.meta.url))

const catalog = fileURLToPath(new URL("../packages/distribution/catalog.mjs", import.meta.url))
const snapshots = process.env.UICONTEXT_SNAPSHOTS
const names = {
  account: "Account",
  "sign-in": "SignIn",
  "sign-up": "SignUp",
  session: "Session",
  "organization-create": "OrganizationCreate",
  "organization-switcher": "OrganizationSwitcher",
  "organization-search": "OrganizationSearch",
  "organization-members": "OrganizationMembers",
  "organization-roles": "OrganizationRoles",
  "organization-role-editor": "OrganizationRoleEditor",
  "organization-invitations": "OrganizationInvitations",
  "organization-inbox": "OrganizationInbox",
  "email-verification": "EmailVerification",
  organizations: "Organizations",
  "organizations-panel": "Organizations panel",
  admin: "Admin",
  "admin-panel": "Admin panel",
  "admin-user-list": "UserList",
  "admin-user-details": "UserDetails",
  "admin-sessions": "Sessions",
}
const variants = {
  uicontext: ["https://uicontext.com/r/button.json", "https://uicontext.com/r/input.json"],
  effectcn: ["@effectcn/button", "@effectcn/input"],
}

const tableControl = (style) =>
  style === "effectcn" ? "@effectcn/table" : "https://uicontext.com/r/table.json"

const toastControl = (style) =>
  style === "effectcn" ? "@effectcn/toast" : "https://uicontext.com/r/toast.json"

test("connected mounts install one native toast host", async () => {
  const { items } = JSON.parse(await readFile(new URL("../registry.json", import.meta.url), "utf8"))
  for (const item of items) {
    const style = item.name.startsWith("effectcn/") ? "effectcn" : "uicontext"
    const connected = [
      "account",
      "admin-panel",
      "organizations-panel",
      "organization-membership-panel",
    ].includes(item.name.split("/").at(-1))
    assert.deepEqual(
      item.registryDependencies?.filter(
        (id) => id.endsWith("/toast") || id.endsWith("/toast.json"),
      ) ?? [],
      connected ? [toastControl(style)] : [],
      item.name,
    )
    assert.deepEqual(
      item.files
        ?.filter((file) => file.target.includes("/toast"))
        .map(({ path, target }) => [path, target]) ?? [],
      connected
        ? [
            ["registry/ui/effect-auth-ui/toasts.ts", "~/src/ui/auth/toasts.ts"],
            [`registry/ui/effect-auth-ui/toasts-${style}.ts`, "~/src/ui/auth/toast-host.ts"],
          ]
        : [],
      item.name,
    )
  }
})

async function checkOrganizationItem(item, slug, deps) {
  const connected = slug === "organizations-panel"
  const bundle = connected || slug === "organizations"
  const roleFilter = bundle || slug === "organization-role-editor"
  const fields =
    roleFilter ||
    slug === "organization-invitations" ||
    slug === "organization-create" ||
    slug === "organization-search"
  const leaves = Object.keys(names).filter(
    (key) => key.startsWith("organization-") || key === "email-verification",
  )
  const table = bundle || slug === "organization-members" || slug === "organization-invitations"
  const disclosure = bundle || slug === "organization-create" || slug === "organization-invitations"
  const selector = slug === "organization-switcher"
  const menu = item.name.startsWith("effectcn/")
    ? "@effectcn/menu"
    : "https://uicontext.com/r/menu.json"
  const expectedFiles = [
    "organization-buttons",
    ...(bundle || slug === "organization-switcher" || slug === "organization-search"
      ? ["organization-summary"]
      : []),
    ...(fields ? ["organization-input"] : []),
    ...(bundle ? leaves : []),
    ...(connected
      ? [
          "organizations",
          "organization-policy",
          "organization-verification",
          "organization-member-page",
          "organization-invitation-page",
          "organization-state",
          "organization-client",
          "organization-panel",
          "organization-mount",
        ]
      : [slug]),
    ...(selector ? ["organization-selector"] : []),
    ...(table ? ["organization-table"] : []),
    ...(disclosure ? ["organization-dialog"] : []),
    ...(roleFilter ? ["organization-filter", "organization-filter-props"] : []),
    ...(connected ? ["account/profile", "toasts", "toast-host"] : []),
  ]
  const controls = fields ? deps : deps.slice(0, 1)
  assert.deepEqual(item.registryDependencies, [
    ...controls,
    ...(selector ? [menu] : []),
    ...(selector && menu === "@effectcn/menu" ? ["@effectcn/avatar"] : []),
    ...(table ? [tableControl(item.name.split("/")[0])] : []),
    ...(disclosure && menu === "@effectcn/menu" ? ["@effectcn/dialog"] : []),
    ...(roleFilter && menu === "@effectcn/menu" ? ["@effectcn/select"] : []),
    ...(connected ? [toastControl(item.name.split("/")[0])] : []),
  ])
  assert.deepEqual(
    item.dependencies,
    connected ? [pin("account"), "@yielded/auth@0.1.0-beta.50", "effect@4.2.2"] : undefined,
  )
  const targets = item.files.map((file) => file.target)
  assert.deepEqual(
    targets,
    expectedFiles.map((key) => `~/src/ui/auth/${key}.ts`),
  )
  for (const file of item.files) {
    assert.match(file.path, /^registry\/ui\/effect-auth-ui\//u)
    assert.equal(file.content, await readFile(new URL("../" + file.path, import.meta.url), "utf8"))
    for (const [, local] of file.content.matchAll(/from "\.\/(.+?)"/g)) {
      assert.ok(targets.includes("~/src/ui/auth/" + local), item.name + " missing " + local)
    }
  }
}

async function checkAdminItem(item, slug, variant, deps) {
  const connected = slug === "admin-panel"
  const bundle = connected || slug === "admin"
  const search = bundle || slug === "admin-user-list"
  const view = (file, target = file) => ["registry/ui/effect-auth-ui/admin/" + file + ".ts", target]
  const files = [
    view("admin-types"),
    [`registry/ui/effect-auth-ui/admin-${variant}.ts`, "admin-buttons"],
  ]
  if (search) files.push([`registry/ui/effect-auth-ui/admin-input-${variant}.ts`, "admin-input"])
  if (slug !== "admin-user-list") files.push(view("admin-confirm"))
  if (bundle) {
    files.push(
      view("admin-user-list"),
      view("admin-user-details"),
      view("admin-sessions"),
      view("admin-views", "admin"),
    )
    if (connected) files.push(view("admin-client"), view("admin-panel"), view("admin-mount"))
  } else files.push(view(slug))
  if (search) {
    const entry = files.find(([, target]) => target === "admin-user-list")
    entry[0] = "registry/ui/effect-auth-ui/admin-user-list-table.ts"
    files.push([`registry/ui/effect-auth-ui/organization-table-${variant}.ts`, "admin-table"])
  }
  if (bundle) files.push([`registry/ui/effect-auth-ui/admin-tabs-${variant}.ts`, "admin-tabs"])
  if (connected)
    files.push(
      ["registry/ui/effect-auth-ui/toasts.ts", "toasts"],
      [`registry/ui/effect-auth-ui/toasts-${variant}.ts`, "toast-host"],
    )
  const tabs = variant === "effectcn" ? "@effectcn/tabs" : "https://uicontext.com/r/tabs.json"
  assert.deepEqual(
    item.registryDependencies,
    search
      ? [
          ...deps,
          tableControl(variant),
          ...(bundle ? [tabs] : []),
          ...(bundle && variant === "effectcn" ? ["@effectcn/dialog"] : []),
          ...(connected ? [toastControl(variant)] : []),
        ]
      : deps.slice(0, 1),
  )
  assert.equal(item.dependencies, undefined)
  assert.deepEqual(
    item.files,
    await Promise.all(
      files.map(async ([path, target]) => ({
        path,
        type: "registry:file",
        target: "~/src/ui/auth/" + target + ".ts",
        content: await readFile(new URL("../" + path, import.meta.url), "utf8"),
      })),
    ),
  )
  const targets = new Set(item.files.map(({ target }) => target))
  for (const { content } of item.files) {
    for (const [, file] of content.matchAll(/from "\.\/(.+?)"/g)) {
      assert.ok(targets.has("~/src/ui/auth/" + file), item.name + " missing " + file)
    }
  }
}

function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "")
}

test("builds both variants without fetching or embedding third-party controls", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "registry-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  run(build, [dir])
  const load = async (name) => JSON.parse(await readFile(join(dir, name + ".json"), "utf8"))
  const manifest = JSON.parse(await readFile(new URL("../registry.json", import.meta.url), "utf8"))
  assert.deepEqual(await load("registry"), manifest)
  const slugs = Object.keys(names)
  const extras = {
    localization: ["localization"],
    "account-es": ["account/account-es"],
    "admin-es": ["admin/admin-es"],
    "organizations-es": [
      "organizations/organization-es",
      "organizations/organization-role-editor-es",
    ],
  }
  const serverFile = async (name) => {
    const path = `registry/server/${name}.ts`
    return {
      path,
      type: "registry:file",
      target: `~/src/auth/${name}.ts`,
      content: await readFile(new URL("../" + path, import.meta.url), "utf8"),
    }
  }
  for (const [slug, file] of [
    ["mutation-http", "mutation-http"],
    ["account-mail", "mail"],
  ]) {
    const item = await load(slug)
    assert.deepEqual(item.dependencies, ["@yielded/auth@0.1.0-beta.50", "effect@4.2.2"])
    assert.deepEqual(item.files, [await serverFile(`account/${file}`)])
  }
  const base = [pin("core"), pin("admin"), "effect@4.2.2"]
  const parts = {
    directory: base,
    sessions: [...base, "@yielded/auth@0.1.0-beta.50"],
    privileges: [...base, "@qadi/core@0.12.0"],
  }
  const servers = Object.keys(parts).map((name) => `admin-${name}-server`)
  const panels = ["", "uicontext/", "effectcn/"]
  for (const [name, dependencies] of Object.entries({ ...parts, routes: [] })) {
    const item = await load(name === "routes" ? "admin-server" : `admin-${name}-server`)
    assert.deepEqual(item.dependencies ?? [], dependencies)
    assert.deepEqual(
      item.registryDependencies ?? [],
      name === "routes"
        ? [...servers.map((id) => `@effect-auth-ui/${id}`), "@effect-auth-ui/mutation-http"]
        : [],
    )
    const path = `registry/server/admin/${name}.ts`
    const content = await readFile(new URL("../" + path, import.meta.url), "utf8")
    assert.doesNotMatch(
      content,
      /playground|from ["'](?:node:|@effect\/sql-|@effect-auth-ui\/qadi|effect-qb)/,
    )
    assert.deepEqual(item.files, [
      { path, type: "registry:file", target: `~/src/auth/admin/${name}.ts`, content },
      ...(name === "routes" ? [await serverFile("admin/http")] : []),
    ])
  }
  for (const prefix of panels) {
    const item = await load(prefix + "admin-full")
    assert.deepEqual(item.registryDependencies, [
      "@effect-auth-ui/admin-server",
      `@effect-auth-ui/${prefix}admin-panel`,
    ])
    assert.deepEqual(item.files ?? [], [])
  }
  const capabilities = ["membership", "invitations", "role-editor", "search"]
  const organizationServers = capabilities.map((name) => `organization-${name}-server`)
  const organizationPanels = capabilities.map((name) => `organization-${name}-panel`)
  const organizationEntries = [
    ...organizationServers,
    "organizations-server",
    ...panels.flatMap((prefix) =>
      [...organizationPanels, "organizations-full"].map((id) => prefix + id),
    ),
  ]
  for (const name of organizationEntries) {
    const item = await load(name)
    assert.equal(item.name, name)
    const files = item.files ?? []
    for (const file of files) {
      const server = name.endsWith("-server")
      assert.equal(file.type, "registry:file")
      assert.ok(
        file.path.startsWith(
          server ? "registry/server/organizations/" : "registry/ui/effect-auth-ui/",
        ),
      )
      assert.ok(file.target.startsWith(server ? "~/src/auth/organizations/" : "~/src/ui/auth/"))
      assert.equal(
        file.content,
        await readFile(new URL("../" + file.path, import.meta.url), "utf8"),
      )
      assert.doesNotMatch(
        file.content,
        /playground|from ["'](?:node:|@effect\/sql-|@effect-auth-ui\/admin|effect-qb)/,
      )
    }
  }
  const serverDependencies = [
    "effect@4.2.2",
    pin("core"),
    pin("organizations"),
    "@yielded/auth@0.1.0-beta.50",
    "@qadi/core@0.12.0",
  ]
  for (const [index, slug] of organizationServers.entries()) {
    const item = await load(slug)
    assert.deepEqual(item.dependencies ?? [], index === 0 ? serverDependencies : [])
    assert.deepEqual(
      item.registryDependencies ?? [],
      index === 0
        ? ["@effect-auth-ui/mutation-http"]
        : [
            "@effect-auth-ui/organization-membership-server",
            ...(index === 1 ? ["@effect-auth-ui/account-mail"] : []),
          ],
    )
    assert.deepEqual(
      item.files.map(({ target }) => target),
      [
        `~/src/auth/organizations/${capabilities[index]}.ts`,
        `~/src/auth/organizations/http-${capabilities[index]}.ts`,
        ...(index === 0 ? ["~/src/auth/organizations/http-internal.ts"] : []),
        ...(index === 1 ? ["~/src/auth/organizations/invitation-mail.ts"] : []),
      ],
    )
  }
  const allServer = await load("organizations-server")
  assert.deepEqual(
    allServer.registryDependencies,
    organizationServers.map((slug) => `@effect-auth-ui/${slug}`),
  )
  assert.deepEqual(
    allServer.files.map(({ target }) => target),
    ["~/src/auth/organizations/routes.ts", "~/src/auth/organizations/http.ts"],
  )
  for (const prefix of panels) {
    for (const [index, slug] of organizationPanels.entries()) {
      const item = await load(prefix + slug)
      const style = prefix.slice(0, -1) || "uicontext"
      assert.deepEqual(
        item.registryDependencies,
        index === 0
          ? [
              ...variants[style],
              tableControl(style),
              ...(style === "effectcn" ? ["@effectcn/dialog", "@effectcn/select"] : []),
              toastControl(style),
            ]
          : [`@effect-auth-ui/${prefix}organization-membership-panel`],
      )
      assert.ok(item.files.length > 0)
      if (index === 0) assert.deepEqual(item.dependencies, ["effect@4.2.2"])
      if (prefix === "") assert.deepEqual(item.files, (await load("uicontext/" + slug)).files)
    }
    const item = await load(prefix + "organizations-full")
    assert.deepEqual(item.registryDependencies, [
      "@effect-auth-ui/organizations-server",
      `@effect-auth-ui/${prefix}organizations-panel`,
    ])
    assert.deepEqual(item.files ?? [], [])
  }
  // Walk only project items; the CLI fetches the external controls separately.
  async function installation(name, visited = new Set(), files = new Map(), packages = new Set()) {
    if (visited.has(name)) return { files, packages }
    visited.add(name)
    const item = await load(name)
    for (const id of item.registryDependencies ?? []) {
      if (id.startsWith("@effect-auth-ui/")) {
        await installation(id.slice("@effect-auth-ui/".length), visited, files, packages)
      } else
        assert.ok(
          [
            ...Object.values(variants).flat(),
            ...Object.keys(variants).map(tableControl),
            ...Object.keys(variants).map(toastControl),
            "@effectcn/dialog",
            "@effectcn/select",
          ].includes(id),
          id,
        )
    }
    for (const id of item.dependencies ?? []) packages.add(id)
    for (const file of item.files ?? []) {
      if (files.has(file.target)) assert.deepEqual(files.get(file.target), file, file.target)
      files.set(file.target, file)
    }
    return { files, packages }
  }
  for (const name of [...organizationEntries, "account-server", "admin-server"]) {
    const { files, packages } = await installation(name)
    for (const [target, file] of files) {
      if (name !== "admin-server") assert.doesNotMatch(target, /\/admin[-/]/)
      // UI adapters also import sibling provider registries. Server imports are all local.
      const relatives = name.endsWith("-server") ? /from "(\.\.?\/.+?)"/g : /from "(\.\/.+?)"/g
      for (const [, local] of file.content.matchAll(relatives)) {
        const sibling = join(target, "..", local).replaceAll("\\", "/")
        assert.ok(files.has(sibling), `${name}: ${target} missing ${sibling}`)
      }
      for (const [, module] of file.content.matchAll(
        /from "(@(?:effect-auth-ui|yielded|qadi)\/[^/"\s]+)/g,
      )) {
        assert.ok(
          [...packages].some((id) => id.startsWith(`${module}@`)),
          `${name}: ${module} undeclared`,
        )
      }
    }
    if (name !== "admin-server")
      for (const id of packages)
        assert.doesNotMatch(
          id,
          /^(?:@effect-auth-ui\/(?:admin|qadi|yielded)|@effect\/sql-|effect-qb)/,
        )
    if (name.endsWith("-panel")) {
      for (const id of packages) assert.doesNotMatch(id, /^@qadi\/|^@effect-auth-ui\/authorization/)
      for (const target of files.keys()) {
        assert.ok(target.startsWith("~/src/ui/auth/"), target)
        if (!name.includes("role-editor"))
          assert.doesNotMatch(target, /role-editor|organization-policy/)
        if (!name.includes("search")) assert.doesNotMatch(target, /organization-search/)
        if (!name.includes("invitations"))
          assert.doesNotMatch(target, /invitations|inbox|verification/)
      }
    }
  }
  const accountDependencies = [pin("account"), "@yielded/auth@0.1.0-beta.50", "effect@4.2.2"]
  const accountServer = await load("account-server")
  assert.deepEqual(accountServer.dependencies, accountDependencies)
  assert.deepEqual(accountServer.registryDependencies, ["@effect-auth-ui/account-mail"])
  const serverPath = "registry/server/account/server.ts"
  assert.deepEqual(accountServer.files, [
    {
      type: "registry:file",
      path: serverPath,
      target: "~/src/auth/account/server.ts",
      content: await readFile(new URL("../" + serverPath, import.meta.url), "utf8"),
    },
  ])
  assert.doesNotMatch(
    accountServer.files[0].content,
    /playground|window|document|from "(?:\.(?!\/mail\.ts")|@effect\/sql-|@qadi|effect\/ui)/,
  )
  for (const prefix of panels) {
    const panel = await load(prefix + "account-panel")
    assert.deepEqual(panel.dependencies, accountDependencies)
    assert.deepEqual(panel.registryDependencies, [`@effect-auth-ui/${prefix}account`])
    assert.deepEqual(panel.files ?? [], [])
    const full = await load(prefix + "account-full")
    assert.deepEqual(full.registryDependencies, [
      "@effect-auth-ui/account-server",
      `@effect-auth-ui/${prefix}account-panel`,
    ])
    assert.deepEqual(full.files ?? [], [])
    const { files, packages } = await installation(prefix + "account-full")
    assert.equal(files.size, 11)
    assert.deepEqual(packages, new Set(accountDependencies))
    assert.ok(files.has("~/src/ui/auth/account/profile.ts"))
    assert.ok(files.has("~/src/auth/account/server.ts"))
    const editor = await installation(prefix + "organization-role-editor-panel")
    assert.deepEqual(
      editor.packages,
      new Set(["effect@4.2.2", pin("core"), pin("organizations"), "@yielded/auth@0.1.0-beta.50"]),
    )
  }
  const components = [
    "theme-switcher",
    "theme",
    "user-avatar",
    "user-button",
    "settings",
    "organization-tabs",
  ]
  for (const prefix of panels) {
    for (const slug of components) {
      const item = await load(prefix + slug)
      const style = prefix === "effectcn/" ? "effectcn" : "uicontext"
      const path = `registry/ui/effect-auth-ui/${slug}-${style}.ts`
      const content = await readFile(new URL("../" + path, import.meta.url), "utf8")
      assert.deepEqual(item.files, [
        { path, type: "registry:file", target: `~/src/ui/auth/${slug}.ts`, content },
      ])
      assert.deepEqual(item.dependencies, ["effect@4.2.2"])
      assert.doesNotMatch(content, /playground|fetch\(|location\.assign/)
      if (["settings", "organization-tabs", "theme-switcher"].includes(slug)) {
        assert.deepEqual(item.registryDependencies, [
          style === "effectcn" ? "@effectcn/tabs" : "https://uicontext.com/r/tabs.json",
          ...(slug === "settings" && style === "uicontext"
            ? ["https://uicontext.com/r/avatar.json"]
            : []),
        ])
        assert.match(
          content,
          style === "effectcn" ? /from "#ui\/tabs"/ : /from "..\/uicontext\/components\/Tabs.ts"/,
        )
      }
      if (slug === "theme-switcher") {
        assert.match(content, /export function mountThemeSwitcher/)
        assert.doesNotMatch(content, /from "\.\/|localStorage|themeItems/)
      }
      if (slug === "theme") {
        assert.match(content, /export function initializeTheme/)
        if (style === "effectcn") {
          assert.deepEqual(item.registryDependencies, ["@effectcn/radio-group", "@effectcn/card"])
          assert.match(content, /from "#ui\/radio-group"/)
        }
        assert.doesNotMatch(content, /organization-buttons|account\//)
      }
      if (slug === "user-button") {
        assert.match(content, /image\?\s*:\s*string/)
      }
      assert.ok(
        item.registryDependencies.every(
          (dep) =>
            dep.startsWith(style === "effectcn" ? "@effectcn/" : "https://uicontext.com/r/") ||
            dep === `@effect-auth-ui/${prefix}user-avatar`,
        ),
      )
    }
  }
  const membership = await load("organization-membership-client")
  assert.deepEqual(membership.dependencies, ["effect@4.2.2"])
  assert.deepEqual(
    membership.files.map((f) => f.target),
    ["~/src/ui/auth/organization-membership-client.ts"],
  )
  const expected = [
    ...panels.flatMap((prefix) => components.map((slug) => prefix + slug)),
    "organization-membership-client",
    "account-server",
    "mutation-http",
    "account-mail",
    ...panels.flatMap((prefix) => [prefix + "account-panel", prefix + "account-full"]),
    ...organizationEntries,
    ...servers,
    "admin-server",
    ...panels.map((prefix) => prefix + "admin-full"),
    ...Object.keys(extras),
    ...slugs,
    ...Object.keys(variants).flatMap((v) => slugs.map((s) => v + "/" + s)),
  ]
  assert.deepEqual((await load("registry")).items.map((item) => item.name).sort(), expected.sort())
  for (const [name, sources] of Object.entries(extras)) {
    const item = await load(name)
    assert.equal(item.name, name)
    assert.deepEqual(item.registryDependencies ?? [], [])
    assert.deepEqual(item.dependencies ?? [], [])
    assert.deepEqual(
      item.files,
      await Promise.all(
        sources.map(async (source) => {
          const path = `registry/ui/effect-auth-ui/${source}.ts`
          const target = source.startsWith("account/") ? source : source.split("/").at(-1)
          const content = await readFile(new URL("../" + path, import.meta.url), "utf8")
          assert.doesNotMatch(
            content,
            /playground|fictici|15 caracteres|Volver a la cuenta|UiContext|effectcn/,
          )
          return { path, type: "registry:file", target: `~/src/ui/auth/${target}.ts`, content }
        }),
      ),
    )
  }
  const views = await readFile(
    new URL("../registry/ui/effect-auth-ui/account-views.ts", import.meta.url),
    "utf8",
  )
  for (const [variant, deps] of Object.entries(variants)) {
    const source = await readFile(
      new URL(`../registry/ui/effect-auth-ui/${variant}.ts`, import.meta.url),
      "utf8",
    )
    for (const [slug, title] of Object.entries(names)) {
      const name = variant + "/" + slug
      const item = await load(name)
      assert.equal(item.name, name)
      assert.equal(item.type, "registry:item")
      assert.equal(item.title, title)
      if (variant === "uicontext") assert.deepEqual(await load(slug), { ...item, name: slug })
      if (slug === "account") {
        assert.deepEqual(item.registryDependencies, [...deps, toastControl(variant)])
        const targets = [
          "account-views",
          "index",
          "account/profile",
          "account/state",
          "account/account",
          "account/client",
          "account/mount",
          "toasts",
          "toast-host",
        ]
        assert.deepEqual(
          item.files.map((file) => file.target),
          targets.map((key) => `~/src/ui/auth/${key}.ts`),
        )
        assert.equal(item.files[1].content, source)
        for (const file of item.files) {
          assert.match(file.path, /^registry\/ui\/effect-auth-ui\//u)
          assert.equal(
            file.content,
            await readFile(new URL("../" + file.path, import.meta.url), "utf8"),
          )
          assert.doesNotMatch(file.content, /playground|apps\//)
          for (const [, local] of file.content.matchAll(/from "(\.{1,2}\/.+?)"/g)) {
            if (!file.target.includes("/account/")) continue
            const target = new URL(local, "file:///" + file.target).pathname.slice(1)
            assert.ok(
              item.files.some((entry) => entry.target === target),
              `${name} missing ${target}`,
            )
          }
        }
        continue
      }
      if (slug.startsWith("organization") || slug === "email-verification") {
        await checkOrganizationItem(item, slug, deps)
        continue
      }
      if (slug.startsWith("admin")) {
        await checkAdminItem(item, slug, variant, deps)
        continue
      }
      assert.deepEqual(item.registryDependencies, deps)
      assert.deepEqual(
        item.files.map((file) => file.path),
        [
          "registry/ui/effect-auth-ui/account-views.ts",
          `registry/ui/effect-auth-ui/${variant}.ts`,
          `registry/ui/effect-auth-ui/${slug}.ts`,
        ],
      )
      assert.deepEqual(
        item.files.map(({ target, content }) => [target, content]),
        [
          ["~/src/ui/auth/account-views.ts", views],
          ["~/src/ui/auth/index.ts", source],
          [`~/src/ui/auth/${slug}.ts`, `export { ${title} } from "./index.ts"\n`],
        ],
      )
    }
  }
  const before = await readFile(join(dir, "registry.json"))
  const retry = spawnSync(process.execPath, [build, dir], { encoding: "utf8" })
  assert.equal(retry.status, 1)
  assert.equal(retry.stdout, "")
  assert.equal(retry.stderr, "Registry output directory must be empty\n")
  assert.deepEqual(await readFile(join(dir, "registry.json")), before)
})

test("builds without pnpm on PATH and releases the temporary directory", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "registry standalone-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const output = join(dir, "out")
  const options = {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, PATH: dir, TMPDIR: dir, TEMP: dir, TMP: dir },
  }
  const result = spawnSync(process.execPath, [build, "out"], options)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "")
  assert.deepEqual(await readdir(dir), ["out"])
  assert.deepEqual(
    await readFile(join(output, "registry.json")),
    await readFile(new URL("../registry.json", import.meta.url)),
  )
  const rejected = spawnSync(process.execPath, [build, "out"], options)
  assert.equal(rejected.status, 1)
  assert.equal(rejected.stdout, "")
  assert.equal(rejected.stderr, "Registry output directory must be empty\n")
  assert.deepEqual(await readdir(dir), ["out"])
})

test("pnpm registry:build uses Nx and checks the destination on every run", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "registry $OUTPUT test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const runBuild = () =>
    spawnSync("pnpm", ["--silent", "registry:build", dir], {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
    })
  const result = runBuild()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /@effect-auth-ui\/distribution:registry-build/)
  const retry = runBuild()
  assert.equal(retry.status, 1)
  assert.match(retry.stdout + retry.stderr, /Registry output directory must be empty/)
  assert.deepEqual(
    await readFile(join(dir, "registry.json")),
    await readFile(new URL("../registry.json", import.meta.url)),
  )
})

test("refuses unreviewed UiContext content before writing any files", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "registry-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, "button.json"), "{}")
  const output = join(dir, "out")
  const result = spawnSync(process.execPath, [catalog, output, dir], { encoding: "utf8" })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /^Error: UiContext button changed; review before updating its pin$/m)
  await assert.rejects(readFile(output), { code: "ENOENT" })
})

test("default Stack catalog reads only the reviewed UiContext documents", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "catalog-local-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const output = join(dir, "catalog.json")
  const block = "data:text/javascript,globalThis.fetch=()=>{throw Error('unexpected network')}"
  const result = spawnSync(process.execPath, ["--import", block, catalog, output], {
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, "")
  const reference = join(dir, "reference.json")
  run(catalog, [reference, fileURLToPath(new URL("./uicontext/", import.meta.url))])
  assert.deepEqual(await readFile(output), await readFile(reference))
})

test("separate UiContext check reports drift without changing the catalog", () => {
  const check = fileURLToPath(new URL("./check-uicontext.mjs", import.meta.url))
  const mock = "data:text/javascript,globalThis.fetch=async()=>Response.json({})"
  const result = spawnSync(process.execPath, ["--import", mock, check], { encoding: "utf8" })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "UiContext drift: button, input, inline-notice\n")
})

async function upstreamItem(name) {
  const directory = snapshots || fileURLToPath(new URL("./uicontext/", import.meta.url))
  return JSON.parse(await readFile(join(directory, name + ".json"), "utf8"))
}

test("Stack Effect rejects edits to the excluded UiContext lock helper", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "catalog-tamper-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const item = await upstreamItem("button")
  const helper = item.files.find((file) => file.target === "~/scripts/uicontext-lock.ts")
  helper.content += "\n// changed\n"
  await writeFile(join(dir, "button.json"), JSON.stringify(item))
  const output = join(dir, "catalog.json")
  const result = spawnSync(process.execPath, [catalog, output, dir], { encoding: "utf8" })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /^Error: UiContext button changed; review before updating its pin$/m)
  await assert.rejects(readFile(output), { code: "ENOENT" })
})

// Official supplies the workspace target. Its schema can change independently
// of our SDK, so exercise the documented command when testing live registries.
async function scaffold(dir, output, contributions) {
  const body = await readFile(output)
  await using server = createServer((req, res) => {
    if (req.url !== "/catalog.json") return res.writeHead(404).end()
    res.writeHead(200, { "Content-Type": "application/json" }).end(body)
  })
  await new Promise((done, fail) => server.once("error", fail).listen(0, "127.0.0.1", done))
  const cli = fileURLToPath(
    new URL("../packages/distribution/node_modules/.bin/stack-effect", import.meta.url),
  )
  await promisify(execFile)(
    cli,
    [
      "create",
      "example",
      "--catalog",
      "official",
      "--catalog",
      `effect-auth-ui=http://127.0.0.1:${server.address().port}/catalog.json`,
      "--target",
      "effect-auth-ui/auth-ui",
      "--runtime",
      "node",
      "--package-manager",
      "pnpm",
      "--typescript",
      "7",
      "--yes",
      "--no-git",
    ],
    { cwd: dir, timeout: 60_000 },
  )
  const app = join(dir, "example")
  await readFile(join(app, "stack.effect.json"))
  await assert.rejects(readdir(join(app, "node_modules")), { code: "ENOENT" })
  const pkg = join(app, "packages/auth-ui")
  const files = (await readdir(pkg, { recursive: true, withFileTypes: true }))
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name))
  const expected = [...contributions.keys()].map((path) =>
    path.replace("{{stack:targetPath}}", pkg),
  )
  assert.deepEqual(files.sort(), expected.sort())
  for (const [path, source] of contributions) {
    if (!path.includes("/src/")) continue
    assert.equal(await readFile(path.replace("{{stack:targetPath}}", pkg), "utf8"), source)
  }
}

test("Stack Effect still ships the complete pinned UiContext package", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "catalog-test-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const output = join(dir, "catalog.json")
  run(catalog, [output, ...(snapshots ? [snapshots] : [])])
  const document = JSON.parse(await readFile(output, "utf8"))
  assert.equal(document.catalogId, "effect-auth-ui")
  assert.ok(document.requiredCapabilities.includes("syntax:stack-template"))
  const [target] = document.targets
  assert.equal(target.kind, "effect-auth-ui")
  assert.deepEqual(target.placement, { root: "packages", defaultDirectory: "auth-ui" })
  const contributions = new Map(target.contributions.map(({ path, contents }) => [path, contents]))
  assert.equal(contributions.size, 29)
  const prefix = "{{stack:targetPath}}/src/ui/"
  assert.equal(
    [...contributions.keys()].filter((path) => path.startsWith(prefix + "uicontext/")).length,
    25,
  )
  assert.match(contributions.get(prefix + "uicontext/LICENSE"), /MIT License/)
  assert.equal(target.contributions.length, contributions.size)
  assert.doesNotMatch(JSON.stringify(document), /uicontext-lock\.ts/)
  const item = await upstreamItem("input")
  for (const source of [await upstreamItem("button"), item, await upstreamItem("inline-notice")]) {
    for (const { target, content } of source.files) {
      if (target === "~/scripts/uicontext-lock.ts") continue
      const shipped = contributions.get(target.replace("~/", "{{stack:targetPath}}/"))
      const original = target.endsWith("/Locale.ts")
        ? shipped.replace(
            "(import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV",
            "import.meta.env?.DEV",
          )
        : shipped
      assert.equal(original, content, target)
    }
  }
  const path = "src/ui/uicontext/components/FormControls.ts"
  const { content } = item.files.find((file) => file.target === "~/" + path)
  assert.match(content, /^import \{ labels \} from "\.\/Locale\.ts"$/m)
  assert.equal(contributions.get("{{stack:targetPath}}/" + path), content)
  for (const [name, source] of [
    ["account-views.ts", "../registry/ui/effect-auth-ui/account-views.ts"],
    ["index.ts", "../registry/ui/effect-auth-ui/uicontext.ts"],
  ]) {
    assert.equal(
      contributions.get(prefix + "auth/" + name),
      await readFile(new URL(source, import.meta.url), "utf8"),
    )
  }
  const manifest = JSON.parse(contributions.get("{{stack:targetPath}}/package.json"))
  assert.deepEqual(manifest.dependencies, { effect: "4.2.2", "@stylexjs/stylex": "0.19.2" })
  assert.equal(manifest.exports["."], "./src/ui/auth/index.ts")
  if (!snapshots) await scaffold(dir, output, contributions)

  // Compile the generated consumer with only its declared, locally prepared dependencies.
  for (const [path, contents] of contributions) {
    assert.match(
      path,
      /^\{\{stack:targetPath\}\}\/(package\.json|tsconfig\.json|src\/ui\/(auth|uicontext)\/[\w./-]+)$/,
    )
    assert.ok(!path.includes(".."))
    const file = join(dir, path.slice("{{stack:targetPath}}/".length))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, contents)
  }
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    const dep = new URL(`../apps/example-uicontext/node_modules/${name}/`, import.meta.url)
    assert.equal(JSON.parse(await readFile(new URL("package.json", dep), "utf8")).version, version)
    const link = join(dir, "node_modules", name)
    await mkdir(dirname(link), { recursive: true })
    await symlink(dep, link, "junction")
  }
  // Use the same TypeScript 7 toolchain as Effect UI hosts, not Astro's TS6.
  const tsc = fileURLToPath(
    new URL("../apps/example-uicontext/node_modules/.bin/tsc", import.meta.url),
  )
  const result = spawnSync(tsc, ["-p", dir, "--strict", "--noEmit"], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "")
})

test("editable Account and policy sources declare their upstream dependencies directly", async () => {
  const { items } = JSON.parse(await readFile(new URL("../registry.json", import.meta.url), "utf8"))
  for (const item of items) {
    for (const file of item.files ?? []) {
      if (file.path.endsWith("/account/client.ts"))
        assert.ok(item.dependencies?.includes("@yielded/auth@0.1.0-beta.50"), item.name)
    }
    assert.ok(
      !item.dependencies?.some((id) => id.startsWith("@effect-auth-ui/authorization@")),
      item.name,
    )
  }
})
