import assert from "node:assert/strict"
import { test } from "node:test"
import { probe, verdict, bunManifest, diagnostic } from "./pm-parity.mjs"

const peers = /ERR_PNPM_PEER_DEP_ISSUES/
test("only a policy rejection counts, never a transport failure or signal", () => {
  assert.equal(probe("pnpm", 1, "ERR_PNPM_PEER_DEP_ISSUES", peers), "pass")
  assert.equal(probe("bun", 1, "network unavailable", peers), "failed")
  assert.equal(probe("bun", null, "", peers), "failed")
  assert.equal(probe("pnpm", 0, "", peers), "failed")
  assert.equal(probe("bun", 0, "warning", peers), "incompatible")
})

test("a measured gap is not a green parity claim or a substitute for completing checks", () => {
  assert.equal(verdict(["pass"]), "Checks passed — parity not established")
  assert.equal(verdict(["pass", "incompatible"]), "No parity")
  assert.equal(verdict(["incompatible", "failed"]), "Benchmark failed — no parity established")
})

test("Bun copy keeps named and default catalogs and scoped overrides without trusting builds", () => {
  const config = {
    packages: ["apps/*"],
    catalog: { ts: "6" },
    catalogs: { effect: { ts: "7" } },
    overrides: { "a>b": "1" },
    allowBuilds: { nx: false },
  }
  const root = { packageManager: "pnpm@11.20.0", private: true }
  assert.deepEqual(bunManifest(root, config), {
    private: true,
    packageManager: "bun@1.4.5",
    trustedDependencies: [],
    overrides: config.overrides,
    workspaces: { packages: config.packages, catalog: config.catalog, catalogs: config.catalogs },
  })
  assert.equal(root.packageManager, "pnpm@11.20.0")
})

test("report the observed failure without exposing child logs", () => {
  for (const [phase, detail, expected] of [
    ["Docs", "Cannot find module '@bruits/satteri-linux-x64-gnu'", "Astro Satteri binding"],
    [
      "Registry",
      "Cannot find module '@effect-auth-ui/distribution/package.json'",
      "Nx distribution executor",
    ],
  ]) {
    assert.equal(diagnostic(phase, 1, detail), expected)
    assert.equal(diagnostic(phase, 1, "unrelated error"), "command failed")
    assert.equal(diagnostic(phase, null, detail), "command failed")
  }
})
