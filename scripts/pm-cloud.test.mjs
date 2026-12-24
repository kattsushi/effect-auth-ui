import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const cli = fileURLToPath(new URL("./pm-cloud.mjs", import.meta.url))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "reader-proof-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const nx = join(root, "parity-test/cold/node_modules/nx")
  mkdirSync(nx, { recursive: true })
  const summary = join(root, "summary")
  writeFileSync(summary, "")
  writeFileSync(join(root, "nx.json"), readFileSync("nx.json"))
  writeFileSync(join(nx, "package.json"), JSON.stringify({ bin: { nx: "fake.mjs" } }))
  writeFileSync(
    join(nx, "fake.mjs"),
    `
    import assert from 'node:assert/strict'
    import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
    const env = process.env
    if (env.FAULT === 'exit') {
      console.error(env.NX_CLOUD_ACCESS_TOKEN)
      console.log('::error::untrusted')
      process.exit(17)
    }
    const warm = env.PHASE === 'warm'
    const scope = '123-2-bun-node'
    const config = JSON.parse(readFileSync('nx.json'))
    assert.equal(config.nxCloudId, JSON.parse(readFileSync('../../nx.json')).nxCloudId)
    assert.ok(config.namedInputs.shared.includes('{workspaceRoot}/parity-scope.json'))
    assert.equal(JSON.parse(readFileSync('parity-scope.json')).scope, scope)
    assert.equal(env.NX_CI_EXECUTION_ID, 'parity-' + scope)
    assert.equal(env.NX_RUN_GROUP, env.NX_CI_EXECUTION_ID)
    assert.equal(env.NX_CLOUD_ACCESS_TOKEN, 'fixture-reader')
    for (const path of [env.NX_CACHE_DIRECTORY, env.NX_WORKSPACE_DATA_DIRECTORY]) {
      assert.ok(!existsSync(path))
      mkdirSync(path)
    }
    for (const name of ['core','account','admin','organizations','playground']) {
      const app = name === 'playground'
      const dist = (app ? 'apps/' : 'packages/') + name + '/dist'
      assert.ok(!existsSync(dist))
      mkdirSync(dist, { recursive: true })
      if (env.FAULT !== 'empty') writeFileSync(dist + '/index.js', env.CONTENT || name)
      for (const task of ['build','test','typecheck'])
        console.log('> nx run ' + (app ? '' : '@effect-auth-ui/') + name + ':' + task + (warm ? ' [remote cache]' : ''))
    }
    if (env.FAULT === 'tasks') console.log('> nx run ' + env.NX_CLOUD_ACCESS_TOKEN)
    if (env.FAULT === 'cache') console.log('Cache: ' + env.NX_CLOUD_ACCESS_TOKEN)
    console.log(warm ? 'Cache: 15/15 hit (100%)' : 'Cache: 0/15 hit (0%)')
  `,
  )
  return {
    summary: () => readFileSync(summary, "utf8"),
    run(phase, overrides = {}, failure) {
      const r = spawnSync(process.execPath, [cli, phase, "reader"], {
        cwd: root,
        encoding: "utf8",
        env: {
          RUNNER_TEMP: root,
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_RUN_ID: "123",
          GITHUB_RUN_ATTEMPT: "2",
          MANAGER: "bun",
          TEST_RUNTIME: "node",
          PHASE: phase,
          GITHUB_EVENT_NAME: "workflow_dispatch",
          GITHUB_REF: "refs/heads/master",
          GITHUB_REF_PROTECTED: "true",
          NX_CLOUD_ENABLED: "true",
          NX_CLOUD_ACCESS_TOKEN: "fixture-reader",
          ...overrides,
        },
      })
      assert.equal(r.status, failure ? 1 : 0, r.stderr)
      assert.equal(r.stdout, "")
      assert.equal(r.stderr, failure ? `Nx Cloud reader ${phase} failed: ${failure}.\n` : "")
    },
  }
}

test("reader uses one salted execution, fresh local stores and verified remote restoration", (t) => {
  const f = fixture(t)
  f.run("cold")
  f.run("warm")
  assert.match(
    f.summary(),
    /^Nx Cloud reader 123-2-bun-node cold: \d+\.\d{3}s, 0\/15 remote hits\.\n\nNx Cloud reader 123-2-bun-node warm: \d+\.\d{3}s, 15\/15 remote hits\.\n\n$/,
  )
})

test("reader rejects mixed, disabled, missing and untrusted access before preparing cold state", (t) => {
  const f = fixture(t)
  for (const invalid of [
    { LAB_WORKSPACE: "a".repeat(24) },
    { NX_CLOUD_ENABLED: "false" },
    { NX_CLOUD_ACCESS_TOKEN: "" },
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_REF_PROTECTED: "false" },
    { GITHUB_RUN_ATTEMPT: "bad" },
  ])
    f.run("cold", invalid, "preflight")
  assert.equal(f.summary(), "")
  f.run("cold")
})

test("reader never reports warm success for changed output bytes", (t) => {
  const f = fixture(t)
  f.run("cold")
  const cold = f.summary()
  f.run("warm", { CONTENT: "changed" }, "output comparison")
  assert.equal(f.summary(), cold)
})

for (const [fault, reason] of [
  ["exit", "Nx execution"],
  ["tasks", "task evidence"],
  ["cache", "cache summary"],
  ["empty", "output snapshot"],
]) {
  test(`reader reports only the phase and safe checkpoint for ${reason}`, (t) => {
    const f = fixture(t)
    f.run("cold", { FAULT: fault }, reason)
    assert.equal(f.summary(), "")
  })
}
