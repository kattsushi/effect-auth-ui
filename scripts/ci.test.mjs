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

function selection(paths, expected) {
  const result = spawnSync(process.execPath, ["scripts/ci-select.mjs"], {
    input: paths.map((path) => `${path}\0`).join(""),
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, "")
  assert.equal(result.stdout, expected, paths.join(", "))
}

const full = "full=true\napps=docs,playground\npacked=true\nexternal=true\nbrowser=true\n"
const minimal = "full=false\napps=\npacked=false\nexternal=false\nbrowser=false\n"
const docs = minimal.replace("apps=", "apps=docs")
const playground = "full=false\napps=docs,playground\npacked=false\nexternal=false\nbrowser=true\n"

test("shared, registry, unknown and empty diffs fail over to full verification", () => {
  selection([], full)
  for (const file of [
    "pnpm-lock.yaml",
    "nx.json",
    "package.json",
    "scripts/build-notices.mjs",
    ".github/workflows/ci.yml",
    "new-tool",
    "registry.json",
    "registry/server/account/mail.ts",
    "packages/config-typescript/base.json",
    "apps/playground/package.json",
  ]) {
    selection([file, "docs/guide.md"], full)
  }
})

test("only select online consumers that use the changed sources", () => {
  selection(
    ["infra/pilot/worker.js", "docs/releases.md", "infra/private-uicontext/access.js"],
    minimal,
  )
  selection(["apps/docs/src/a\npacked=true.astro", "CHANGELOG.md"], docs)
  selection(["apps/playground/src/start.ts"], playground)
  selection(["apps/example-effectcn/src/app.ts"], docs.replace("external=false", "external=true"))
  selection(["scripts/optional-packages.test.mjs"], minimal.replace("packed=false", "packed=true"))
  selection(["packages/distribution/catalog.mjs"], docs.replace("external=false", "external=true"))
  selection(
    ["apps/example-uicontext/index.html", "apps/playground/src/web/main.ts"],
    playground.replace("external=false", "external=true"),
  )
  selection(
    ["packages/admin/src/Admin.ts", ".nx/version-plans/admin.md"],
    full.replace("full=true", "full=false"),
  )
})

test("verify always plans and stages; only PRs may narrow consumer checks", () => {
  assert.match(ci, /^  verify:$/m)
  assert.match(
    ci,
    /git diff --no-renames --name-only -z "\$BASE" HEAD .*node scripts\/ci-select.mjs/,
  )
  for (const [command, gate] of [
    ["optional-packages.test", "packed"],
    ["external-install.test", "external"],
    ["pnpm test:browser", "browser"],
    ["playwright install", "external"],
    ["playwright install", "browser"],
  ]) {
    const step = steps.find((step) => step.includes(command))
    assert.ok(step.includes(`steps.select.outputs.${gate} != 'false'`), command)
    assert.doesNotMatch(step, /secrets\./)
  }
  assert.doesNotMatch(
    steps.find((step) => step.includes("id: site")),
    /if:/,
  )
  assert.match(ci, /path: \$\{\{ steps.site.outputs.directory \}\}/)
  assert.match(ci, /infra\/private-uicontext\/\*\.test.mjs/)
  assert.match(ci, /demo-challenge/)
})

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
  assert.ok(pr.includes("pnpm check:global"))
  assert.match(pr, /pnpm check\s/)
  assert.match(pr, /nx run-many -t ci-check/)
})

test("missing opt-in or token keeps local checks; other steps never get cache credentials", () => {
  assert.match(ci, /NX_NO_CLOUD: 'true'/)
  const scoped = steps.filter((step) => step.includes("secrets."))
  assert.equal(scoped.length, 2)
  for (const step of scoped) {
    assert.match(step, /NX_CLOUD_ACCESS_TOKEN:/)
    assert.match(step, /NX_NO_CLOUD:/)
    assert.doesNotMatch(step, /install|audit|release|test:browser|registry:build|GITHUB_ENV/)
  }
  assert.doesNotMatch(ci, /start-ci-run|start-agent|fix-ci|NX_CLOUD_AUTH_TOKEN/)
})
