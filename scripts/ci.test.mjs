import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")

test("CI restores only the pnpm store after setting up pnpm and reads complete Git history", () => {
  assert.match(ci, /fetch-depth: 0/)
  assert.ok(ci.indexOf("pnpm/action-setup@") < ci.indexOf("actions/setup-node@"))
  assert.match(ci, /cache: pnpm/)
  assert.doesNotMatch(ci, /\.nx\/cache|node_modules|nx-cloud/)
  assert.match(ci, /pnpm install --frozen-lockfile --strict-peer-dependencies/)
})

test("PR checks use the merge base while master still runs full checks", () => {
  assert.match(ci, /git merge-base/)
  assert.match(ci, /nx affected -t check/)
  assert.match(ci, /nx release plan:check/)
  assert.match(ci, /run: pnpm check\n/)
  assert.match(ci, /node --test scripts\/release/)
  assert.match(ci, /node --test scripts\/external-install.test.mjs/)
})

test("CI only verifies; Alchemy owns deployments, not Nx Release or PR scripts", () => {
  assert.match(ci, /branches: \[master\]/)
  assert.match(ci, /contents: read/)
  assert.match(ci, /persist-credentials: false/)
  assert.doesNotMatch(
    ci,
    /pull_request_target|: write|release:prepare|git push|npm publish|alchemy (deploy|destroy)/,
  )
})

const steps = ci.split(/^      - /m).slice(1)

test("only protected master pushes can use the environment-scoped cache writer", () => {
  const trusted =
    "vars.NX_CLOUD_ENABLED == 'true' && github.event_name == 'push' && github.ref == 'refs/heads/master' && github.ref_protected"
  assert.ok(ci.includes(trusted + " && 'nx-cache-writer' || 'ci-verification'"))
  assert.ok(ci.includes("CACHE_WRITER: ${{ " + trusted + " }}"))
  assert.match(ci, /deployment: false/)
  const full = steps.find((step) => step.includes("run: pnpm check\n"))
  assert.ok(full.includes("env.CACHE_WRITER == 'true' && secrets.NX_CACHE_WRITE || ''"))
  assert.ok(full.includes("env.CACHE_WRITER != 'true' || !secrets.NX_CACHE_WRITE"))
})

test("only internal pull requests into master can read the shared cache", () => {
  assert.ok(
    ci.includes(
      "vars.NX_CLOUD_ENABLED == 'true' && github.event_name == 'pull_request' && github.base_ref == 'master' && github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]' && github.event.pull_request.user.login != 'dependabot[bot]'",
    ),
  )
  const pr = steps.find((step) => step.includes("nx affected"))
  assert.ok(pr.includes("env.CACHE_READER == 'true' && secrets.NX_CACHE_READ || ''"))
  assert.ok(pr.includes("env.CACHE_READER != 'true' || !secrets.NX_CACHE_READ"))
  assert.ok(pr.includes("pnpm check:shared"))
})

test("missing opt-in or token keeps local checks; other steps never get cache credentials", () => {
  assert.match(ci, /NX_NO_CLOUD: 'true'/)
  const scoped = steps.filter((step) => step.includes("secrets."))
  assert.equal(scoped.length, 3)
  for (const step of scoped) {
    assert.match(step, /NX_CLOUD_ACCESS_TOKEN:/)
    assert.match(step, /NX_NO_CLOUD:/)
    assert.doesNotMatch(step, /install|audit|release|test:browser|registry:build|GITHUB_ENV/)
  }
  assert.doesNotMatch(ci, /start-workers|start-agent|--distribute-on|fix-ci|NX_CLOUD_AUTH_TOKEN/)
})

test("initialize Nx Cloud once before Nx commands, with no workers or unauthenticated runs", () => {
  const init = steps.filter((step) => step.includes("start-ci-run"))
  assert.equal(init.length, 1)
  const [setup] = init
  assert.equal(
    steps.find((step) => step.includes("pnpm exec nx ")),
    setup,
  )
  assert.ok(steps.indexOf(setup) > steps.findIndex((step) => step.includes("pnpm audit")))
  assert.ok(
    setup.includes(
      "env.CACHE_WRITER == 'true' && secrets.NX_CACHE_WRITE || env.CACHE_READER == 'true' && secrets.NX_CACHE_READ || ''",
    ),
  )
  assert.ok(setup.includes("if: env.CACHE_WRITER == 'true' || env.CACHE_READER == 'true'"))
  assert.match(setup, /NX_NO_CLOUD: 'false'/)
  const script = setup.split("run: |\n")[1]
  for (const token of ["", "fixture"]) {
    const result = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-euc", `pnpm() { echo "$*"; }\n${script}`],
      {
        encoding: "utf8",
        env: { NX_CLOUD_ACCESS_TOKEN: token },
      },
    )
    assert.equal(result.status, 0)
    assert.equal(result.stderr, "")
    assert.equal(result.stdout, token ? "exec nx start-ci-run --no-distribution\n" : "")
  }
})
