import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { rolldown } from "rolldown"
import { schedule } from "./schedule.ts"

const timestamp = "2030-01-02T03:04:00.000Z"
const now = Date.parse(timestamp) - 3600000
assert.equal(schedule(timestamp, now), "4 3 2 1 *")
for (const bad of ["invalid", timestamp.replace("04:00", "04:01"), new Date(now).toISOString()])
  assert.throws(() => schedule(bad, now))
for (const delay of [1200000, 86400000])
  assert.equal(schedule(timestamp, Date.parse(timestamp) - delay), "4 3 2 1 *")
for (const delay of [1199999, 86400001])
  assert.throws(() => schedule(timestamp, Date.parse(timestamp) - delay))
const dir = mkdtempSync(join(tmpdir(), "eau-pilot-"))
try {
  const build = await rolldown({
    input: "infra/pilot/worker.js",
    platform: "neutral",
    external: /^(node|cloudflare):/,
    resolve: { conditionNames: ["workerd", "worker", "browser", "import", "default"] },
  })
  const { output } = await build.generate({ format: "esm", codeSplitting: false, minify: true })
  await build.close()
  assert.equal(output.length, 1)
  const code = output[0].code
  writeFileSync(join(dir, "worker.js"), code)
  writeFileSync(
    join(dir, "check.js"),
    `import worker, { Sandbox } from './worker.js'
export { Sandbox }
export default {async test(_, env) {
  if ('fetch' in worker) throw Error('unexpected HTTP entry')
  const at = Math.floor(Date.now() / 60000) * 60000 - 60000
  const run = (scheduledTime, target = at, DB = env.DB) => worker.scheduled(
    {scheduledTime,noRetry(){}}, {...env,DB,AT:new Date(target).toISOString()})
  const denied = {getByName(){throw Error('unexpected database access')}}
  for (const offset of [-60000, -1, 60000, 31536000000, NaN])
    await run(at + offset, at, denied)
  await run(at - 3600000, at - 3600000, denied)
  for (const offset of [0, 59999]) {
    let claims = 0
    await run(at + offset, at, {getByName(){return {fetch(){claims++; return new Response(null,{status:409})}}}})
    if (claims !== 1) throw Error('valid minute boundary rejected')
  }
  // Hosted cron fired at 21:48:37, not on the minute boundary.
  await Promise.all([run(at + 37000), run(at + 37000)])
  await run(at + 37000)
}}`,
  )
  writeFileSync(
    join(dir, "config.capnp"),
    `using W = import "/workerd/workerd.capnp";
const config :W.Config = (services = [(name = "test",worker = (
 globalOutbound = "offline", compatibilityDate = "2026-10-01", compatibilityFlags = ["nodejs_compat"], modules = [(name = "check.js", esModule = embed "check.js"),(name = "worker.js", esModule = embed "worker.js")],
 durableObjectNamespaces = [(className = "Sandbox", uniqueKey = "pilot", enableSql = true)],
 durableObjectStorage = (localDisk = "store"),
 bindings = [(name = "STAGE",text = "main"),(name = "DB", durableObjectNamespace = (className = "Sandbox")),(name = "AT",text = "${timestamp}"),(name = "HOST",text = "pilot.example.test")]
)),(name = "offline",worker = (compatibilityDate = "2026-10-01", modules = [(name = "offline.js", esModule = "export default {fetch(){throw Error('offline')}}")])),(name = "store",disk = (path = "state", writable = true))]);`,
  )
  const result = execFileSync("workerd", ["test", "-d", `store=${dir}`, "config.capnp"], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15000,
  })
  assert.equal(result, "pilot:register:ok\npilot:passwordSignIn:ok\n")
  console.log("Private schedule, registration and sign-in passed")
} finally {
  rmSync(dir, { recursive: true, force: true })
}
