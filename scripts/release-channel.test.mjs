import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"

const base = "0.1.0-beta.1"
const projects = ["core", "account", "admin", "organizations"].map((n) => `@effect-auth-ui/${n}`)
const notes = `## ${base}\n\n**Registry migration:** None.\n`
const examples = [
  "registry/README.md",
  "registry/greenfield.md",
  "docs/community-preview.md",
  "packages/account/README.md",
  "packages/core/README.md",
  "apps/docs/src/components/OrganizationGuide.astro",
]
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "release-channel-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const files = {
    "nx.json": JSON.stringify({
      release: { projects, projectsRelationship: "fixed", versionPlans: true },
    }),
    "registry.json": JSON.stringify({
      items: [{ dependencies: projects.map((p) => `${p}@${base}`) }],
    }),
    "CHANGELOG.md": `${notes}\n## 0.0.1\n`,
    "docs/release-notes.md": notes,
  }
  for (const [i, name] of projects.entries()) {
    files[`packages/${name.split("/")[1]}/package.json`] =
      JSON.stringify(
        {
          name,
          version: base,
          publishConfig: { access: "public" },
          peerDependencies: i >= 2 ? { [projects[0]]: base } : {},
        },
        null,
        2,
      ) + "\n"
  }
  for (const file of examples) files[file] = `install ${base} (not ${base}0)`
  return (args, { error, version = base, change } = {}) => {
    change?.(files)
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), source)
    }
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "release-channel.mjs"), ...args],
      { cwd, encoding: "utf8" },
    )
    assert.deepEqual(
      { status, stdout, stderr },
      error
        ? { status: 1, stdout: "", stderr: `${error}\n` }
        : { status: 0, stdout: `${version}\n`, stderr: "" },
    )
    const paths = readdirSync(cwd, { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    )
    assert.equal(paths.length, Object.keys(files).length)
    for (const [path, source] of Object.entries(files)) {
      const expected =
        path === "CHANGELOG.md" || path === "docs/release-notes.md"
          ? source
          : source.replaceAll(/0\.1\.0-beta\.1(?!\d)/g, version)
      assert.equal(readFileSync(join(cwd, path), "utf8"), expected, path)
    }
  }
}

test("validates the latest prepared beta without stamping history", (t) => fixture(t)(["beta"]))
for (const [tags, version] of [
  [[], `${base}.dev.42`],
  [[`v${base}`, "v0.2.0-beta.9", "v0.0.1"], "0.1.0-beta.2.dev.42"],
]) {
  test(`stamps ${version} without consuming plans`, (t) =>
    fixture(t)(["unstable", "42", JSON.stringify(tags)], {
      version,
      change: (f) => {
        f[".nx/version-plans/change.md"] = "pending"
      },
    }))
}
const unstable = ["unstable", "42", "[]"]
for (const [args, error, change] of [
  [["unstable", "0", "[]"], "Expected a positive run number"],
  [["unstable", "01", "[]"], "Expected a positive run number"],
  [["unstable", "1", "{}"], "Expected a JSON array of published v-tags"],
  [["unstable", "1", '["beta"]'], "Expected a JSON array of published v-tags"],
  [["unstable", "1", '["v0.1.0-beta.10"]'], "A newer beta is already published"],
  [
    ["beta"],
    "Pending Nx version plans",
    (f) => {
      f[".nx/version-plans/next.md"] = "pending"
    },
  ],
  [
    ["beta"],
    "Expected the fixed Nx release group",
    (f) => {
      f["nx.json"] = f["nx.json"].replace("fixed", "independent")
    },
  ],
  [
    ["beta"],
    "Expected matching latest beta notes",
    (f) => {
      f["CHANGELOG.md"] = `## 0.2.0\n${notes}`
    },
  ],
  [
    ["beta"],
    "Expected matching latest beta notes",
    (f) => {
      f["docs/release-notes.md"] += "extra"
    },
  ],
  [
    ["beta"],
    "Expected current registry pins",
    (f) => {
      f["registry.json"] = f["registry.json"].replaceAll(base, "1.0.0")
    },
  ],
  [
    unstable,
    "Expected current registry pins",
    (f) => {
      f["registry.json"] = '{"items":[]}'
    },
  ],
  [
    unstable,
    `@effect-auth-ui/admin must pin @effect-auth-ui/core@${base} as a peer`,
    (f) => {
      const path = "packages/admin/package.json"
      f[path] = f[path].replace(`core\": \"${base}`, 'core": "1.0.0')
    },
  ],
]) {
  test(`rejects ${args.join(" ")}: ${error}`, (t) => fixture(t)(args, { error, change }))
}
