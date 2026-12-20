import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"

// Use a private PATH with only fixture commands. Never invoke npm or a live registry.
function simulate(t, channel, existing = "") {
  const dir = mkdtempSync(join(tmpdir(), "npm-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const version = channel === "beta" ? "0.1.0-beta.1" : "0.1.0-beta.1.dev.42"
  const names = ["core", "account", "admin", "organizations"]
  for (const name of names)
    writeFileSync(join(dir, `effect-auth-ui-${name}-${version}.tgz`), "test")
  writeFileSync(
    join(dir, "tar"),
    `#!/bin/bash
leaf=\${2##*/effect-auth-ui-}
echo '{"name":"@effect-auth-ui/'"\${leaf%%-*}"'","version":"${version}","publishConfig":{"access":"public"}}'
`,
    { mode: 0o700 },
  )
  writeFileSync(
    join(dir, "npm"),
    `#!/bin/bash
echo "$1 \${2##*/} $3 $4 $5 $6 $7 $8 $9"
`,
    { mode: 0o700 },
  )
  writeFileSync(
    join(dir, "offline.mjs"),
    `import {createHash} from 'node:crypto'
const integrity='sha512-'+createHash('sha512').update('test').digest('base64')
let calls=0
globalThis.fetch=async()=>Response.json(++calls<=4 ? {versions:{},'dist-tags':{${channel}:'${existing}'}} : {versions:{'${version}':{dist:{integrity}}},'dist-tags':{${channel}:'${version}'}})`,
  )
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      join(dir, "offline.mjs"),
      resolve("scripts/release-publish.mjs"),
      dir,
      channel,
      version,
    ],
    {
      cwd: dir,
      encoding: "utf8",
      env: {
        PATH: dir,
        GITHUB_ACTIONS: "true",
        GITHUB_REF: "refs/heads/master",
        GITHUB_EVENT_NAME: channel === "beta" ? "workflow_dispatch" : "workflow_run",
      },
    },
  )
  return {
    result,
    expected: names
      .map(
        (name) =>
          `publish effect-auth-ui-${name}-${version}.tgz --registry https://registry.npmjs.org/ --ignore-scripts --tag ${channel} --access public\n`,
      )
      .join(""),
  }
}
for (const channel of ["unstable", "beta"]) {
  test(`${channel}: use only the requested tag and publish dependencies first`, (t) => {
    const { result, expected } = simulate(t, channel)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, "")
    assert.equal(result.stdout, expected)
  })
  test(`${channel}: refuse a stale release before any upload`, (t) => {
    const { result } = simulate(
      t,
      channel,
      channel === "beta" ? "0.1.0-beta.2" : "0.1.0-beta.1.dev.43",
    )
    assert.equal(result.status, 1)
    assert.equal(result.stdout, "")
    assert.match(result.stderr, /Stale/)
  })
}
