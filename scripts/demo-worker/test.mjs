import { cpSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { rolldown } from "rolldown"

for (const app of ["uicontext", "effectcn", "shared", "public-uicontext"])
  test(`${app} Worker: login, restart, isolation, permissions, quotas and logout`, async (t) => {
    const shared = app === "shared"
    const preview = app === "public-uicontext"
    const stage = preview ? "pr-43" : "main"
    const host = preview
      ? "pr-43-effect-auth-ui-uicontext-main.fixture.workers.dev"
      : "demo.example.test"
    const dir = mkdtempSync(join(tmpdir(), "eau-do-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const build = await rolldown({
      input: shared ? "scripts/demo-worker/shared.js" : "scripts/demo-worker/probe.js",
      platform: "neutral",
      external: /^(node|cloudflare):/,
      resolve: {
        alias: { "demo-entry": `${process.cwd()}/infra/workers/${app}.ts` },
        conditionNames: ["workerd", "worker", "browser", "import", "default"],
      },
    })
    try {
      await build.write({
        file: join(dir, "worker.js"),
        format: "esm",
        codeSplitting: false,
        minify: true,
      })
    } finally {
      await build.close()
    }
    writeFileSync(
      join(dir, "offline.js"),
      `export default {async fetch(request){if(request.url!=="https://challenges.cloudflare.com/turnstile/v0/siteverify")throw Error("network disabled");const [action,app]=(await request.formData()).get("response").split("_");return Response.json({success:true,hostname:app?app+".example.test":"${host}",action})}}`,
    )
    for (const phase of ["register", "resume", "before-expiry", "expired"]) {
      if (phase === "resume") cpSync(join(dir, "test"), join(dir, "snapshot"), { recursive: true })
      if (phase === "before-expiry")
        cpSync(join(dir, "snapshot"), join(dir, "test"), { recursive: true })
      writeFileSync(
        join(dir, "config.capnp"),
        `using W = import "/workerd/workerd.capnp";
const config :W.Config = (services = [(name = "test",worker = (
 globalOutbound = "offline", compatibilityDate = "2026-10-01", modules = [(name = "worker.js", esModule = embed "worker.js")],
 durableObjectNamespaces = [(className = "Sandbox", uniqueKey = "test", enableSql = true),(className = "Fixture",uniqueKey = "fixture",enableSql = true)],
 durableObjectStorage = (localDisk = "store"),
 bindings = [${shared ? '(name = "EAU_DEMO_POLICY",text = "{\\"domain\\":\\"example.test\\",\\"maxAccounts\\":1,\\"dailyRegistrations\\":1}"),' : ""}(name = "STAGE",text = "${stage}"),(name = "TEST", durableObjectNamespace = (className = "Fixture")),(name = "DB", durableObjectNamespace = (className = "Sandbox")), (name = "PHASE",text = "${phase}"), (name = "HOST",text = "${host}")]
)),(name = "offline",worker = (compatibilityDate = "2026-10-01", modules = [(name = "offline.js", esModule = embed "offline.js")])),(name = "store",disk = (path = "state", writable = true))]);`,
      )
      execFileSync("workerd", ["test", "-d", `store=${dir}`, "config.capnp"], {
        cwd: dir,
        stdio: "inherit",
        encoding: "utf8",
        timeout: 20000,
      })
    }
  })
