import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "build-notices-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

for (const [target, required] of Object.entries({
  docs: ["Pagefind", "Julian Kühnel", "Svelte", "Lucide", "Cole Bemis", "Paweł Kuna",
    "Tibor Schiemann", "Tailwind Labs", "@aria-ui/utils@0.1.7", "@aria-ui/utils@0.1.8"],
  playground: ["Daniel van der Merwe", "rolldown@"],
  "example-uicontext": ["Daniel van der Merwe", "Checkfu", "Meta Platforms"],
  "example-effectcn": ["Daniel van der Merwe", "Tailwind Labs", "Dany Castillo", "local only"],
  "installed/uicontext": ["Checkfu", "Meta Platforms"],
  "installed/effectcn": ["Tailwind Labs", "Dany Castillo", "local only"],
})) {
  test(`${target} includes project terms and artifact-specific notices`, async (t) => {
    const out = scratch(t)
    const { writeNotices } = await import("./build-notices.mjs")
    writeNotices(target, out)
    const read = () => readFileSync(join(out, "THIRD_PARTY_NOTICES.txt"), "utf8")
    const notices = read()
    assert.equal(readFileSync(join(out, "LICENSE"), "utf8"), readFileSync("LICENSE", "utf8"))
    for (const marker of ["Effectful Technologies", "Vite contributors", ...required]) {
      assert.ok(notices.includes(marker), marker)
    }
    if (target === "docs") {
      for (const name of ["Lucide", "Tabler", "Mark", "Svelte", "Tailwind"]) {
        assert.ok(notices.includes(readFileSync(`licenses/${name}.txt`, "utf8").trim()), name)
      }
      assert.ok(notices.includes("Nova CSS: tailwindcss@4.3.3"))
    }
    assert.equal(notices.includes("Checkfu"), target.endsWith("uicontext"))
    assert.ok(notices.includes(readFileSync("apps/docs/node_modules/effect/LICENSE", "utf8").trim()))
    writeNotices(target, out)
    assert.equal(read(), notices)
  })
}

test("missing attribution stops generation before either file is written", async (t) => {
  const root = scratch(t)
  const out = scratch(t)
  writeFileSync(join(root, "LICENSE"), "MIT License\n")
  const { writeNotices } = await import("./build-notices.mjs")
  assert.throws(() => writeNotices("docs", out, root), /Incomplete notice: LICENSE/)
  assert.deepEqual(readdirSync(out), [])
})

test("Lucide requires ISC terms even when Feather's MIT text is present", async (t) => {
  const root = scratch(t)
  const out = scratch(t)
  const licenses = scratch(t)
  symlinkSync(resolve("apps"), join(root, "apps"), "dir")
  symlinkSync(resolve("LICENSE"), join(root, "LICENSE"))
  symlinkSync(licenses, join(root, "licenses"), "dir")
  for (const name of ["Lucide", "Tabler", "Mark", "Svelte", "Tailwind"]) {
    const text = readFileSync(`licenses/${name}.txt`, "utf8")
    writeFileSync(join(licenses, name + ".txt"), text.replace("Permission to use, copy", ""))
  }
  const { writeNotices } = await import("./build-notices.mjs")
  assert.throws(() => writeNotices("docs", out, root), /Incomplete notice: Lucide/)
  assert.deepEqual(readdirSync(out), [])
})
