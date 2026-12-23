import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"

// Use a private PATH with only fixture commands. Never invoke npm or a live registry.
function simulate(t, channel, existing = "", scenario = "immediate") {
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
const scenario='${scenario}'
const prior={versions:{},'dist-tags':{${channel}:'${existing}'||undefined}}
if('${existing}') prior.versions['${existing}']={dist:{integrity}}
const published={versions:{'${version}':{dist:{integrity}}},'dist-tags':{${channel}:'${version}'}}
globalThis.setTimeout=(done)=>queueMicrotask(done)
globalThis.fetch=async(url,options)=>{
  if(scenario==='fresh' && options.cache!=='no-store') throw Error('stale registry read')
  if(scenario==='parallel' && !options.signal){
    calls++
    await Promise.resolve()
    if(calls!==4) throw Error('sequential preflight')
    return Response.json(prior)
  }
  if(!options.signal && scenario==='last' && url.endsWith('organizations'))
    return new Response(null,{status:503})
  if(options.signal && scenario==='second' && url.endsWith('account'))
    return new Response(null,{status:502})
  if(++calls<=4) return scenario==='missing' ? new Response(null,{status:404}) : Response.json(prior)
  if(scenario==='delayed' && calls===5) return new Response(null,{status:404})
  if(scenario==='delayed' && calls===6) return Response.json(prior)
  if(scenario==='delayed' && calls===7) return Response.json({...published,'dist-tags':prior['dist-tags']})
  if(scenario==='timeout') return Response.json(prior)
  if(scenario==='conflict') published.versions['${version}'].dist.integrity='wrong'
  return Response.json(published)
}`,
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
      timeout: 5000,
      encoding: "utf8",
      env: {
        PATH: dir,
        BASELINE: scenario === "race" ? "none" : existing || "none",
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
test("publish a changed group when the selected unstable baseline still matches", (t) => {
  const { result, expected } = simulate(t, "unstable", "0.1.0-beta.1.dev.41")
  assert.deepEqual([result.status, result.stdout, result.stderr], [0, expected, ""])
})
test("missing registry metadata cannot authorize a first unstable upload", (t) => {
  const { result } = simulate(t, "unstable", "", "missing")
  assert.equal(result.status, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /Missing package metadata/)
})
test("reject a changed unstable baseline before uploading anything", (t) => {
  const { result } = simulate(t, "unstable", "0.1.0-beta.1.dev.41", "race")
  assert.equal(result.status, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /Unstable baseline changed/)
})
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
  test(`${channel}: wait for the version and tag without publishing twice`, (t) => {
    const { result, expected } = simulate(t, channel, "", "delayed")
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, expected)
    assert.equal(result.stderr, "")
  })
  for (const scenario of ["timeout", "conflict"]) {
    test(`${channel}: stop after Core on ${scenario}`, (t) => {
      const { result, expected } = simulate(t, channel, "", scenario)
      assert.equal(result.status, 1)
      assert.equal(result.stdout, expected.split("\n")[0] + "\n")
      assert.match(
        result.stderr,
        scenario === "timeout"
          ? /Timed out waiting for @effect-auth-ui\/core/
          : /conflicting tarball/,
      )
    })
  }
}

for (const scenario of ["fresh", "parallel"]) {
  test(`unstable metadata reads: ${scenario}, with ordered uploads`, (t) => {
    const { result, expected } = simulate(t, "unstable", "0.1.0-beta.1.dev.35", scenario)
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, expected, ""])
  })
}

for (const channel of ["beta", "unstable"]) {
  for (const scenario of ["last", "second"]) {
    test(`${channel}: stop at ${scenario} registry failure`, (t) => {
      const { result, expected } = simulate(t, channel, "", scenario)
      assert.equal(result.status, 1)
      assert.equal(
        result.stdout,
        scenario === "last" ? "" : expected.split("\n").slice(0, 2).join("\n") + "\n",
      )
      assert.match(
        result.stderr,
        scenario === "last" ? /organizations: registry 503/ : /account: registry 502/,
      )
    })
  }
}
