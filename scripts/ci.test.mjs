import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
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

function runSection(start, end, env, stub) {
  const code = ci.split(start)[1]?.split(end)[0]
  assert.ok(code)
  return spawnSync(
    "bash",
    ["--noprofile", "--norc", "-euo", "pipefail", "-c", `${stub}\n${code}`],
    { encoding: "utf8", env: { ...env, BASE: "safe-base" } },
  )
}

test("local Nx planning skips exactly an empty affected graph and fails closed", () => {
  for (const [graph, status, output] of [
    ['{"tasks":{"tasks":{}}}', 0, ""],
    ['{"tasks":{"tasks":{"core:check":{}}}}', 0, "checked\n"],
    ["{}", 1, ""],
    ['{"tasks":{"tasks":[]}}', 1, ""],
  ]) {
    const r = runSection(
      "# Begin affected preflight",
      "# End affected preflight",
      { GRAPH: graph, NX_CLOUD_ACCESS_TOKEN: "fixture", NX_NO_CLOUD: "false" },
      `pnpm(){
      if [[ $* == *--graph=stdout* ]];then
        [[ $NX_NO_CLOUD == true && -z $NX_CLOUD_ACCESS_TOKEN ]] || return 11
        echo "$GRAPH"
      else
        [[ $NX_CLOUD_ACCESS_TOKEN == fixture && $NX_NO_CLOUD == false ]] || return 12
        echo checked
      fi
    }`,
    )
    assert.equal(r.status, status, r.stderr)
    assert.equal(r.stdout, output)
    if (status) assert.match(r.stderr, /Invalid Nx task graph/)
    else assert.equal(r.stderr, "")
  }
})

test("overlap packed consumers and Chromium setup without dropping either failure", () => {
  for (const [packed, chromium] of [
    [0, 0],
    [1, 0],
    [0, 2],
    [1, 2],
  ]) {
    const result = runSection(
      "# Begin independent checks",
      "# End independent checks",
      { PACKED: "true", CHROMIUM: "true" },
      `node(){ echo packed;return ${packed}; };pnpm(){ echo chromium;return ${chromium}; }`,
    )
    assert.equal(result.status, packed || chromium, result.stderr)
    assert.deepEqual(result.stdout.trim().split("\n").sort(), ["chromium", "packed"])
    assert.equal(result.stderr, "")
  }
})

test("partial consumer gates preserve selected failures", () => {
  for (const [PACKED, CHROMIUM, status, output] of [
    ["false", "false", 0, ""],
    ["true", "false", 17, "P\n"],
    ["false", "true", 18, "C\n"],
  ]) {
    const r = runSection(
      "# Begin independent checks",
      "# End independent checks",
      { PACKED, CHROMIUM },
      `node(){ [[ $EAU_ONLINE_CONSUMERS == 1 ]] || return 9; echo P; return 17; }
       pnpm(){ [[ -z \${EAU_ONLINE_CONSUMERS:-} ]] || return 10; echo C; return 18; }`,
    )
    assert.deepEqual([r.status, r.stdout, r.stderr], [status, output, ""])
  }
})

test("CI keeps trigger identity and labels every step, including the required check report", () => {
  assert.match(ci, /^name: CI$/m)
  assert.doesNotMatch(ci, /^run-name:/m, "Alchemy and Release require workflow_run.name === CI")
  assert.ok(steps.every((step) => step.startsWith("name: ")))
  const report = steps.at(-1)
  assert.match(report, /CONTEXT: .*github.event.pull_request.number.*github.event_name.*github.sha/)
  assert.match(report, /if: always\(\)/)
  assert.doesNotMatch(report, /secrets\.|toJSON|github\.event\.pull_request\.title/)
  for (const step of steps.slice(0, -1)) {
    const id = step.match(/\bid: (\w+)/)?.[1]
    assert.ok(id && report.includes(`steps.${id}.outcome`), step.split("\n")[0])
  }
  assert.match(ci, /::group::/)
  assert.match(ci, /::endgroup::/)
})

test("workflow lint verifies the pinned binary before executing it", () => {
  const lint = steps.find((step) => step.includes("actionlint_"))
  assert.match(lint, /actionlint_1\.7\.12_linux_amd64\.tar\.gz/)
  assert.match(lint, /[a-f0-9]{64} .*sha256sum -c -[\s\S]+tar -x[\s\S]+actionlint.*ci\.yml/)
})

test("summary reports actual results, selected scope and elapsed time on success and failure", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ci-summary-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [full, plan, mode, event] of [
    ["false", "success", "Affected"],
    ["true", "success", "Full"],
    ["", "skipped", "Full", "push"],
    ["", "skipped", "Unavailable", "pull_request"],
    ["", "failure", "Unavailable"],
  ]) {
    const file = join(dir, plan + mode)
    const r = runSection(
      "# Begin CI summary",
      "# End CI summary",
      {
        FULL: full,
        PLAN: plan,
        CONTEXT: "CI · PR #20 · 4e36406",
        START: "100",
        RESULTS: "Workspace success\nBrowser skipped\nRegistry failure\nUpload cancelled",
        GITHUB_STEP_SUMMARY: file,
        GITHUB_EVENT_NAME: event ?? "pull_request",
      },
      "date(){ echo 142; }",
    )
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stderr, "")
    assert.equal(r.stdout, "")
    assert.equal(
      readFileSync(file, "utf8"),
      `## Verification · ${mode} · 42s\n\nCI · PR #20 · 4e36406\n\n| Check | Result |\n| --- | --- |\n| Workspace | success |\n| Browser | skipped |\n| Registry | failure |\n| Upload | cancelled |\n`,
    )
  }
})
