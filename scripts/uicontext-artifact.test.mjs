import assert from "node:assert/strict"
import fs from "node:fs"
import { stage, install, plan } from "./uicontext-artifact.mjs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

test("only browser files and notices leave a fresh build", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "ui-test-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dist = join(root, "dist")
  fs.mkdirSync(join(dist, "assets"), { recursive: true })
  const files = ["LICENSE", "THIRD_PARTY_NOTICES.txt", "assets/index-abc.css"]
  const out = join(root, "out")
  const entry = '<script src="/assets/index-abc.js"></script>'
  for (const name of files) fs.writeFileSync(join(dist, name), name)
  for (const html of [
    '<link rel="stylesheet" href="/assets/index-abc.css">',
    `<!--${entry}-->`,
    `<svg>${entry}</svg>`,
    entry.replace("src", 'language="vbscript" src'),
    entry.replace("src", 'type="application/json" src'),
    '<script src="/assets/spanish-abc.js"></script>',
  ]) {
    fs.writeFileSync(join(dist, "index.html"), html)
    assert.throws(() => stage(dist, out), /Missing client entry/)
    assert.deepEqual(fs.readdirSync(root), ["dist"])
    if (html.startsWith("<link")) fs.writeFileSync(join(dist, "assets/index-abc.js"), "js")
  }
  files.push("assets/index-abc.js", "assets/spanish-abc.js")
  for (const name of [...files, "server.js", "demo-challenge.js", "worker.js"])
    fs.writeFileSync(join(dist, name), name)
  fs.writeFileSync(join(dist, "index.html"), entry)
  stage(dist, out)
  assert.deepEqual(
    fs.readdirSync(out, { recursive: true }).sort(),
    [...files, "assets", "index.html"].sort(),
  )
  fs.symlinkSync("../server.js", join(dist, "assets/index-link.js"))
  assert.throws(() => stage(dist, join(root, "unsafe")), /Unexpected browser asset/)
})

test("registry rejects traversal, unknown origins and changed controls before writing", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "ui-source-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(join(root, "src"))
  fs.mkdirSync(join(root, "uicontext"))
  const { items } = JSON.parse(fs.readFileSync("registry.json", "utf8"))
  for (const { name } of items)
    if (/^(?:uicontext\/)?[\w-]+$/.test(name))
      fs.writeFileSync(join(root, name + ".json"), '{"files":[]}')
  const item = join(root, "uicontext/account-full.json")
  fs.writeFileSync(
    item,
    JSON.stringify({ files: [{ target: "~/src/ui/auth/../../test.ts", content: "bad" }] }),
  )
  await assert.rejects(install(root, root), /Unexpected target/)
  const get = t.mock.method(globalThis, "fetch", async () => Response.json({ files: [] }))
  for (const [url, error] of [
    ["https://bad.invalid/r/avatar.json", /Unknown control/],
    ["https://uicontext.com/r/avatar.json", /UiContext drift/],
  ]) {
    fs.writeFileSync(item, JSON.stringify({ files: [], registryDependencies: [url] }))
    await assert.rejects(install(root, root), error)
  }
  assert.equal(get.mock.callCount(), 1)
  assert.deepEqual(fs.readdirSync(join(root, "src")), [])
})

test("selection compares real Nx hashes and ignores unrelated changes", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "ui-plan-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const path of [
    "nx.json",
    "package.json",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "registry.json",
    "registry",
    "apps/example-uicontext",
    "apps/example-effectcn",
    "scripts/example-plan.mjs",
    "scripts/example-registry-inputs.mjs",
    "packages",
  ])
    fs.cpSync(path, join(root, path), {
      recursive: true,
      filter: (src) => !/(?:^|\/)(node_modules$|dist$|\.)/.test(src),
    })
  fs.symlinkSync(join(process.cwd(), "node_modules"), join(root, "node_modules"))
  const base = plan(root)
  fs.writeFileSync(join(root, "apps/example-effectcn/index.html"), "unrelated")
  assert.equal(plan(root, base), base)
  fs.writeFileSync(join(root, "apps/example-uicontext/index.html"), "changed")
  assert.notEqual(plan(root, base), base)
})
