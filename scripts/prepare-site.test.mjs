import assert from "node:assert/strict"
import {
  link,
  mkdir,
  mkdtempDisposable,
  readFile,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"

const origin = "https://effect-auth-ui-pr-42.example.workers.dev"
const provisional = "https://effect-auth-ui.dev/r/"
const homepage = "http://127.0.0.1:4350"
const items = [{ name: "sign-in" }, { name: "uicontext/sign-in" }]
const manifest = JSON.stringify({ homepage, items, description: homepage })
const required = {
  "index.html": `${provisional}sign-in.json ${provisional}other.json https://effect-auth-ui.dev/docs/`,
  "releases/index.html": "releases",
  LICENSE: "license",
  "THIRD_PARTY_NOTICES.txt": "notices",
  "r/LICENSE": "license",
  "r/registry.json": manifest,
  "r/sign-in.json": JSON.stringify(items[0]),
  "r/uicontext/sign-in.json": JSON.stringify(items[1]),
}

async function fixture(t, overrides = {}) {
  const dir = await mkdtempDisposable(join(tmpdir(), "site-"))
  t.after(() => dir.remove())
  for (const [name, content] of Object.entries({ ...required, ...overrides })) {
    if (content === null) continue
    const path = join(dir.path, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
  return dir.path
}

const read = (dir, name) => readFile(join(dir, name), "utf8")
import { prepareSite as prepare } from "./prepare-site.mjs"

for (const stage of ["main", "prod", "pr-42"]) {
  test(`${stage}: preserve built HTML and JS and set indexing policy`, async (t) => {
    const untouched = {
      "index.html": required["index.html"],
      "_astro/install.hash.js": provisional,
      "vendor/lib.js": provisional,
      "_astro/vendor.hash.js": provisional,
      "text.css": provisional,
    }
    const dir = await fixture(t, untouched)
    await prepare(dir, stage, origin)
    assert.deepEqual(JSON.parse(await read(dir, "r/registry.json")), {
      homepage: origin,
      items,
      description: homepage,
    })
    for (const [file, value] of Object.entries(untouched))
      assert.equal(await read(dir, file), value)
    if (stage === "prod") await assert.rejects(read(dir, "_headers"), { code: "ENOENT" })
    else assert.equal(await read(dir, "_headers"), "/*\n  X-Robots-Tag: noindex\n")
  })
}

test("reject invalid stage or noncanonical workers.dev origin", async (t) => {
  const dir = await fixture(t)
  for (const stage of ["master", "pr-0", "pr-01", "pr-1/x", "pr-1.5", undefined])
    await assert.rejects(prepare(dir, stage, origin), /stage/)
  for (const url of [
    undefined,
    "http://app.example.workers.dev",
    "https://workers.dev",
    "https://app.workers.dev.invalid",
    `${origin}/`,
    `${origin}:443`,
    `${origin}?a`,
    "https://user@app.example.workers.dev",
  ])
    await assert.rejects(prepare(dir, "main", url), /origin/)
  assert.equal(await read(dir, "index.html"), required["index.html"])
})

for (const [label, overrides] of [
  ...Object.keys(required).map((name) => [`missing ${name}`, { [name]: null }]),
  ...[
    "_worker.js",
    "_worker.js/index.js",
    "_routes.json",
    "_headers",
    "_redirects",
    "installed/app.js",
    "deep/.hidden",
    "private.pem",
    "credentials.json",
    "r/extra.json",
    "r/uicontext/index.html",
  ].map((name) => [name, { [name]: "unsafe" }]),
  ["empty license", { LICENSE: "" }],
  ["invalid JSON", { "r/sign-in.json": "{" }],
  ["wrong nested name", { "r/uicontext/sign-in.json": JSON.stringify(items[0]) }],
  [
    "duplicate item",
    { "r/registry.json": JSON.stringify({ homepage, items: [...items, items[0]] }) },
  ],
  [
    "path traversal",
    { "r/registry.json": JSON.stringify({ homepage, items: [{ name: "../outside" }] }) },
  ],
]) {
  test(`reject ${label} before changing files`, async (t) => {
    const dir = await fixture(t, overrides)
    await assert.rejects(prepare(dir, "main", origin), /artifact/)
    if (overrides["index.html"] !== null)
      assert.equal(await read(dir, "index.html"), required["index.html"])
    if (!("_headers" in overrides)) await assert.rejects(read(dir, "_headers"), { code: "ENOENT" })
  })
}

test("reject symlink roots, linked directories and hard links", async (t) => {
  const dir = await fixture(t)
  const alias = join(dir, "alias")
  await symlink(dir, alias)
  await assert.rejects(prepare(alias, "prod", origin), /artifact/)
  await assert.rejects(prepare(dir, "prod", origin), /artifact/)
  const other = await fixture(t)
  await link(join(dir, "index.html"), join(other, "copy.html"))
  await assert.rejects(prepare(other, "prod", origin), /artifact/)
})

test("25 MiB includes replacement growth", async (t) => {
  const dir = await fixture(t, { "asset.bin": "x" })
  const limit = 25 * 1024 * 1024
  await truncate(join(dir, "asset.bin"), limit + 1)
  await assert.rejects(prepare(dir, "prod", origin), /artifact/)
  await truncate(join(dir, "asset.bin"), limit)
  await truncate(join(dir, "index.html"), limit)
  const large = JSON.stringify({
    homepage,
    items,
    description: "x".repeat(limit - manifest.length),
  })
  await writeFile(join(dir, "r/registry.json"), large)
  await assert.rejects(prepare(dir, "prod", origin), /artifact/)
  await writeFile(join(dir, "r/registry.json"), manifest)
  await prepare(dir, "prod", origin)
})

test("20,000 file budget includes generated headers", async (t) => {
  const dir = await fixture(t)
  for (let i = Object.keys(required).length; i < 20_000; i++)
    await writeFile(join(dir, String(i)), "x")
  await assert.rejects(prepare(dir, "main", origin), /artifact/)
  await prepare(dir, "prod", origin)
})

test("only workers.dev deployments use the current origin for registry URLs", async () => {
  const { registryExample } = await import("../apps/docs/src/components/registry-origin.ts")
  const example = `pnpm dlx shadcn@latest registry add "@effect-auth-ui=${provisional}{name}.json" '@effectcn=https://www.effectcn.com/r/{name}.json'`
  assert.equal(registryExample(example, origin), example.replace(provisional, `${origin}/r/`))
  assert.equal(
    registryExample(`${provisional}account-es.json`, origin),
    `${origin}/r/account-es.json`,
  )
  for (const local of [
    "http://localhost:4321",
    "https://example.org",
    "https://app.workers.dev.invalid",
    "http://app.example.workers.dev",
  ])
    assert.equal(registryExample(example, local), example)
})

test("validate every archived registry and isolate its origin before serving production", async (t) => {
  const v = "0.1.0-beta.1"
  const prefix = `v/${v}/`
  const entries = Object.fromEntries(Object.entries(required).map(([k, val]) => [prefix + k, val]))
  const catalog = JSON.stringify({ versions: [v] })
  const dir = await fixture(t, { ...entries, "versions.json": catalog })
  await prepare(dir, "prod", origin)
  assert.equal(JSON.parse(await read(dir, prefix + "r/registry.json")).homepage, `${origin}/v/${v}`)
  for (const broken of [
    { [prefix + "r/uicontext/sign-in.json"]: null },
    { "versions.json": JSON.stringify({ versions: [] }) },
  ]) {
    const invalid = await fixture(t, { ...entries, "versions.json": catalog, ...broken })
    await assert.rejects(prepare(invalid, "prod", origin), /artifact/)
    assert.equal(await read(invalid, "r/registry.json"), manifest)
    assert.equal(await read(invalid, prefix + "r/registry.json"), manifest)
  }
})
