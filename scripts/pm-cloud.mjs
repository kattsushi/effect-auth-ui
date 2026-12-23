import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { join, dirname } from "node:path"
import { stripVTControlCharacters } from "node:util"

export const projects = [
  "@effect-auth-ui/core",
  "@effect-auth-ui/account",
  "@effect-auth-ui/admin",
  "@effect-auth-ui/organizations",
  "playground",
]
export const selection = [
  "run-many",
  "-t",
  "build,typecheck,test",
  "--parallel=2",
  `--projects=${projects.join(",")}`,
  "--outputStyle=static",
]
const tasks = projects.flatMap((p) => ["build", "test", "typecheck"].map((t) => `${p}:${t}`)).sort()

export function evidence(output, phase) {
  const lines = stripVTControlCharacters(output)
    .split(/\r?\n/)
    .map((l) => l.trim())
  const warm = phase === "warm"
  const seen = lines
    .filter((l) => l.startsWith("> nx run "))
    .map((l) => {
      const match = l.match(/^> nx run (\S+)(?:\s+(\[remote cache\]))?$/)
      assert.ok(match && Boolean(match[2]) === warm)
      return match[1]
    })
  assert.deepEqual(seen.sort(), tasks)
  assert.deepEqual(
    lines.filter((l) => l.startsWith("Cache:")).map((l) => l.replace(/\s+/g, " ")),
    [warm ? "Cache: 15/15 hit (100%)" : "Cache: 0/15 hit (0%)"],
  )
}

export function configure(config, id, scope) {
  assert.match(id, /^[a-f0-9]{24}$/)
  assert.ok(config.nxCloudId && config.nxCloudId !== id)
  assert.match(scope, /^\d+-\d+-(pnpm-node|pnpm-bun|bun-node|bun-bun)$/)
  const next = structuredClone(config)
  next.nxCloudId = id
  next.namedInputs.shared.push("{workspaceRoot}/bun.lock", "{workspaceRoot}/parity-scope.json")
  return next
}

const folders = [
  "packages/core",
  "packages/account",
  "packages/admin",
  "packages/organizations",
  "apps/playground",
]
function snapshot(dir) {
  const result = {}
  for (const folder of folders) {
    const dist = join(dir, folder, "dist")
    const files = globSync("**/*", { cwd: dist, exclude: [], withFileTypes: true }).filter((f) =>
      f.isFile(),
    )
    assert.ok(files.length)
    for (const f of files) {
      const path = join(f.parentPath, f.name)
      result[path.slice(dir.length)] = createHash("sha256").update(readFileSync(path)).digest("hex")
    }
  }
  return result
}

function main(phase) {
  const {
    RUNNER_TEMP: temp,
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
    MANAGER: pm,
    TEST_RUNTIME: rt,
    LAB_WORKSPACE: id,
  } = process.env
  assert.ok(["cold", "warm"].includes(phase))
  assert.equal(process.env.GITHUB_REF, "refs/heads/master")
  assert.equal(process.env.GITHUB_REF_PROTECTED, "true")
  const roots = globSync("parity-*", { cwd: temp })
  assert.equal(roots.length, 1)
  const base = join(temp, roots[0])
  const dir = join(base, "cold")
  const file = join(dir, "nx.json")
  const scope = `${run}-${attempt}-${pm}-${rt}`
  const config = configure(JSON.parse(readFileSync("nx.json")), id, scope)
  const identity = JSON.stringify({
    scope,
    node: process.version,
    bun: pm === "bun" || rt === "bun" ? "1.4.5" : null,
  })
  const stamp = join(dir, "parity-scope.json")
  const hashes = join(base, "outputs.json")
  if (phase === "cold") {
    writeFileSync(file, JSON.stringify(config))
    writeFileSync(stamp, identity, { flag: "wx" })
  } else {
    assert.equal(readFileSync(file, "utf8"), JSON.stringify(config))
    assert.equal(readFileSync(stamp, "utf8"), identity)
    for (const folder of folders)
      renameSync(join(dir, folder, "dist"), join(base, folder.split("/")[1] + "-outputs"))
  }
  for (const folder of folders) assert.ok(!existsSync(join(dir, folder, "dist")))
  // Same frozen installation, but independent, initially empty local stores.
  const state = join(base, phase + "-state")
  mkdirSync(state)
  const cli = join(dir, "node_modules/nx")
  const start = performance.now()
  const r = spawnSync(
    process.execPath,
    [join(cli, JSON.parse(readFileSync(join(cli, "package.json"))).bin.nx), ...selection],
    {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      env: {
        ...process.env,
        PATH: `${base}:${dirname(process.execPath)}:/usr/bin:/bin`,
        NX_CACHE_DIRECTORY: join(state, "cache"),
        NX_WORKSPACE_DATA_DIRECTORY: join(state, "data"),
        NX_NO_CLOUD: "false",
        NX_SKIP_NX_CACHE: "false",
        NX_DAEMON: "false",
      },
    },
  )
  const seconds = ((performance.now() - start) / 1000).toFixed(3)
  assert.equal(r.status, 0)
  evidence(r.stdout, phase)
  const artifacts = snapshot(dir)
  if (phase === "cold") writeFileSync(hashes, JSON.stringify(artifacts), { flag: "wx" })
  else assert.deepEqual(artifacts, JSON.parse(readFileSync(hashes)))
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `Nx Cloud ${scope} ${phase}: ${seconds}s, ${phase === "cold" ? 0 : 15}/15 remote hits.\n\n`,
  )
}
if (import.meta.main) {
  try {
    main(process.argv[2])
  } catch {
    console.error(
      "Remote cache evidence incomplete: check workspace, task results and cache availability.",
    )
    process.exitCode = 1
  }
}
