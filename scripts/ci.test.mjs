import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")

test("CI restores only the pnpm store after setting up pnpm and reads complete Git history", () => {
  assert.match(ci, /fetch-depth: 0/)
  const setup = readFileSync(
    new URL("../.github/actions/setup-workspace/action.yml", import.meta.url),
    "utf8",
  )
  assert.deepEqual(
    setup
      .trim()
      .split("\n")
      .map((line) => line.split(" #")[0].trim())
      .filter((line) => !line.startsWith("- name:")),
    [
      "name: Set up workspace",
      "description: Restore the pnpm store and verify the frozen installation on a fresh runner.",
      "runs:",
      "using: composite",
      "steps:",
      "uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1",
      "uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
      "with:",
      "node-version: 26",
      "cache: pnpm",
      "cache-dependency-path: pnpm-lock.yaml",
      "shell: bash",
      "run: pnpm install --frozen-lockfile --strict-peer-dependencies",
      "shell: bash",
      "run: pnpm peers check",
    ],
  )
  assert.doesNotMatch(ci + setup, /\.nx\/cache|node_modules|nx-cloud/)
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

function selection(paths, expected, ...args) {
  const result = spawnSync(process.execPath, ["scripts/ci-select.mjs", ...args], {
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

test("master keeps release inputs full even in mixed diffs, without changing PR scope", () => {
  for (const file of [
    ".nx/version-plans/deleted.md",
    ".nx/version-plans/changed.md",
    "CHANGELOG.md",
    "docs/release-notes.md",
    "docs/community-preview.md",
    "apps/docs/src/components/OrganizationGuide.astro",
    "packages/core/src/index.ts",
    "packages/distribution/catalog.mjs",
    "registry.json",
    "scripts/release-select.sh",
    "pnpm-lock.yaml",
    "new-tool",
  ]) {
    selection(["docs/guide.md", file], full, "--master")
  }
  selection([".nx/version-plans/changed.md", "CHANGELOG.md"], docs)
  selection(["apps/playground/src/start.ts"], playground, "--master")
  selection(
    ["apps/example-effectcn/src/app.ts"],
    docs.replace("external=false", "external=true"),
    "--master",
  )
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

test("only protected master pushes look up a baseline; the workspace still checks everything", () => {
  const lookup = steps.find((step) => step.includes("id: baseline"))
  assert.ok(
    lookup?.includes(
      "if: github.event_name == 'push' && github.ref == 'refs/heads/master' && github.ref_protected",
    ),
  )
  assert.match(lookup, /GH_TOKEN: \$\{\{ github.token \}\}/)
  assert.match(lookup, /bash scripts\/ci-baseline.sh/)
  assert.ok(lookup.includes("toJSON(github.event.forced) == 'false'"))
  assert.ok(job("verify").includes("FORCED: ${{ toJSON(github.event.forced) }}"))
  assert.match(job("plan"), /actions: read/)
  assert.equal(ci.match(/actions: read/g).length, 1)
  assert.match(job("plan"), /BASE: \$\{\{ steps.baseline.outputs.base \}\}/)
  assert.match(job("verify"), /BASE: \$\{\{ needs.plan.outputs.base \}\}/)
  assert.match(
    job("workspace"),
    /id: master\n        if: github.event_name != 'pull_request'[\s\S]*run: pnpm check\n/,
  )
})

test("plan narrows master consumers only with a baseline and a complete diff", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ci-plan-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const code = job("plan").split("id: select")[1].split("run: |\n")[1]
  const sha = "a".repeat(40)
  for (const [event, base, diffStatus, expected, file = "apps/playground/src/start.ts"] of [
    ["push", sha, 0, `base=${sha}\n${playground}`],
    ["push", sha, 1, full],
    ["push", sha, 0, `base=${sha}\n${full}`, "CHANGELOG.md"],
    ["push", sha, 0, `base=${sha}\n${minimal}`, "docs/guide.md"],
    ["push", "", 0, full],
    ["workflow_dispatch", "", 0, full],
    ["pull_request", "", 0, `base=${sha}\n${playground}`],
  ]) {
    const output = join(dir, event + base + diffStatus + file.replaceAll("/", "-"))
    const result = spawnSync(
      "bash",
      [
        "-eo",
        "pipefail",
        "-c",
        `git() {
          case "$*" in
            'merge-base target HEAD') echo ${sha} ;;
            'diff --no-renames --name-only -z ${sha} HEAD') printf '%s\\0' "$FILE"; return ${diffStatus} ;;
            *) exit 4 ;;
          esac
        }
        ${code}`,
      ],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          GITHUB_EVENT_NAME: event,
          GITHUB_OUTPUT: output,
          FILE: file,
          BASE_SHA: "target",
          BASE: base,
        },
      },
    )
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, "", ""])
    assert.equal(readFileSync(output, "utf8"), expected)
  }
})

test("verify always plans and stages; consumer checks follow their own flags", () => {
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
    const lane = job(gate === "packed" ? "packages" : "browser")
    assert.ok(
      lane.includes(command) && lane.includes(`needs.plan.outputs.${gate} != 'false'`),
      command,
    )
    if (command === "pnpm test:browser" || command === "external-install.test") {
      assert.ok(step.includes(`needs.plan.outputs.${gate} != 'false'`))
    }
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

test("UiContext builds only on internal preview PRs and cannot block Docs", () => {
  const [docs, build, upload] = steps
    .slice(steps.findIndex((s) => s.includes("id: upload\n")))
    .slice(0, 3)
  assert.ok(docs.includes("name: preview-input-${{ github.run_attempt }}"))
  assert.ok(build.includes(docs.match(/if: .+/)[0]))
  assert.match(build, /BASE: \$\{\{ needs.plan.outputs.base \}\}/)
  assert.match(build, /node scripts\/uicontext-artifact.mjs/)
  assert.match(upload, /if: steps.ui.outcome == 'success' && steps.ui.outputs.directory != ''/)
  assert.ok(upload.includes(docs.match(/uses: actions\/upload-artifact@\w{40}/)[0]))
  assert.ok(upload.includes("name: uicontext-static-${{ github.run_attempt }}"))
  assert.ok(upload.includes("path: ${{ steps.ui.outputs.directory }}"))
  for (const step of [build, upload]) {
    assert.match(step, /continue-on-error: true/)
    assert.match(step, /timeout-minutes: \d+/)
    assert.doesNotMatch(step, /secrets\.|effectcn|NX_CLOUD_ACCESS_TOKEN/)
  }
})

test("workspace runs offline deployment suites after setup and both Nx build paths", () => {
  const workspace = job("workspace")
  assert.match(
    workspace,
    /uses: \.\/\.github\/actions\/setup-workspace[\s\S]*--projects=docs,playground[\s\S]*run: pnpm check\n[\s\S]*Check deployment contracts offline/,
  )
  const contracts = workspace
    .split("      - name: ")
    .find((step) => step.startsWith("Check deployment contracts offline\n"))
  assert.ok(
    contracts
      ?.split("\n")
      .includes(
        "          node --test scripts/{alchemy,deploy,prepare-site,prepare-uicontext}.test.mjs",
      ),
  )
  assert.ok(
    contracts
      ?.split("\n")
      .includes(
        "          node --test scripts/{example-previews,example-lifecycle,example-evidence,example-uicontext-lifecycle}.test.mjs",
      ),
  )
  assert.ok(
    contracts.includes(
      [
        "src=apps/example-uicontext/src",
        'mkdir "$src/auth" "$src/ui" "$src/ui/auth" "$src/ui/auth/account"',
        'cp -R registry/server/. "$src/auth/"',
        'cp registry/ui/effect-auth-ui/account/profile.ts "$src/ui/auth/account/"',
        'cp registry/ui/effect-auth-ui/localization.ts "$src/ui/auth/"',
        "node --test scripts/{deliver-uicontext,uicontext-changes,example-public-deployment,example-public-lifecycle}.test.mjs",
      ].join("\n          "),
    ),
  )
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
    { encoding: "utf8", env: { BASE: "safe-base", ...env } },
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

function stepCommand(lane, needle) {
  const step = lane.split(/^      - /m).find((part) => part.includes(needle))
  return step.split("run: ")[1].replace(/^\|\n/, "")
}

const missing =
  "error while loading shared libraries: libX.so: cannot open shared object file: No such file or directory"
const denied = "error while loading shared libraries: libX.so: Permission denied"
const host = "Host system is missing dependencies to run browsers.\nMissing libraries:\n  libX.so"
const repair = "Chromium needs system libraries.\n"
for (const [scenario, failure, status, output, stderr] of [
  ["ready", "", 0, "install\nlaunch\nclose\n", ""],
  ["missing", missing, 0, "install\nlaunch\ndeps\nlaunch\nclose\n", repair],
  ["host", host, 0, "install\nlaunch\ndeps\nlaunch\nclose\n", repair],
  ["download", "", 14, "install\n", ""],
  ["apt", missing, 15, "install\nlaunch\ndeps\n", repair],
  ["still missing", missing, 42, "install\nlaunch\ndeps\nlaunch\n", repair + repair],
  ["broken", missing, 1, "install\nlaunch\ndeps\nlaunch\n", repair + "crash\n"],
  ["unexpected", "crash", 1, "install\nlaunch\n", "crash\n"],
  ["permission", denied, 1, "install\nlaunch\n", denied + "\n"],
  ["close", missing, 1, "install\nlaunch\nclose\n", missing + "\n"],
]) {
  test(`Chromium provisioning: ${scenario}`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "ci-chromium-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const command = stepCommand(job("browser"), "playwright install")
    const pkg = join(dir, "apps/playground/node_modules/@playwright/test")
    mkdirSync(pkg, { recursive: true })
    mkdirSync(join(dir, "scripts"))
    copyFileSync("scripts/ci-chromium.mjs", join(dir, "scripts/ci-chromium.mjs"))
    writeFileSync(
      join(pkg, "index.js"),
      `
      const { SCENARIO, FAILURE, REPAIRED } = process.env
      exports.chromium = {
        async launch() {
          console.log("launch")
          if (REPAIRED && SCENARIO === "broken") throw Error("crash")
          if (FAILURE && SCENARIO !== "close" && (!REPAIRED || SCENARIO === "still missing"))
            throw Error(FAILURE)
          return { async close() {
            console.log("close")
            if (SCENARIO === "close") throw Error(FAILURE)
          } }
        }
      }
    `,
    )
    const stub = `
      pnpm(){
        case "$*" in
          "--filter ./apps/playground exec playwright install --only-shell chromium")
            echo install; if [[ $SCENARIO == download ]]; then return 14; fi ;;
          "--filter ./apps/playground exec playwright install-deps chromium")
            echo deps; if [[ $SCENARIO == apt ]]; then return 15; fi; export REPAIRED=yes ;;
          *) return 99 ;;
        esac
      }`
    const r = spawnSync("bash", ["-eo", "pipefail", "-c", stub + "\n" + command], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: process.env.PATH, SCENARIO: scenario, FAILURE: failure },
      timeout: 5000,
    })
    assert.deepEqual([r.status, r.stdout, r.stderr], [status, output, stderr])
  })
}

test("packed consumers and Chromium run independently without masking command failures", () => {
  for (const [id, needle, stub, code] of [
    [
      "packages",
      "optional-packages.test",
      "node(){ [[ $EAU_ONLINE_CONSUMERS == 1 ]] || exit 9; return 17; }",
      17,
    ],
    [
      "browser",
      "playwright install",
      "pnpm(){ [[ -z ${EAU_ONLINE_CONSUMERS:-} ]] || exit 10; return 18; }",
      18,
    ],
  ]) {
    const lane = job(id)
    assert.doesNotMatch(lane, /continue-on-error|needs: (packages|browser)/)
    const command = stepCommand(lane, needle)
    const r = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", "-c", `${stub}\n${command}`],
      { encoding: "utf8", env: {} },
    )
    assert.deepEqual([r.status, r.stdout, r.stderr], [code, "", ""])
  }
})

test("CI keeps trigger identity and labels every step, including the required check report", () => {
  assert.match(ci, /^name: CI$/m)
  assert.doesNotMatch(ci, /^run-name:/m, "Alchemy and Release require workflow_run.name === CI")
  assert.ok(steps.every((step) => step.startsWith("name: ")))
  const workspace = job("workspace")
    .split(/^      - /m)
    .slice(1)
  const report = workspace.at(-1)
  assert.match(steps.at(-1), /if: always\(\)/)
  for (const lane of ["plan", "workspace", "packages", "browser"])
    assert.ok(steps.at(-1).includes(`needs.${lane}.result`))
  assert.match(report, /CONTEXT: .*github.event.pull_request.number.*github.event_name.*github.sha/)
  assert.match(report, /if: always\(\)/)
  assert.doesNotMatch(report, /secrets\.|toJSON|github\.event\.pull_request\.title/)
  for (const step of workspace.slice(0, -1)) {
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
    ["false", "success", "Full workspace, selected consumers", "push"],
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

function job(id) {
  const body = ci.split(`\n  ${id}:\n`)[1]?.split(/^  \w+:$/m)[0]
  assert.ok(body, `missing job ${id}`)
  return body
}

test("parallel jobs share frozen setup, but only the workspace can use remote cache", () => {
  assert.match(ci, /cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/)
  assert.match(ci, /github.event.pull_request.number \|\| github.run_id/)
  for (const id of ["workspace", "packages", "browser"]) {
    const lane = job(id)
    assert.match(lane, /needs: plan/)
    assert.match(
      lane,
      /persist-credentials: false[\s\S]*uses: .\/\.github\/actions\/setup-workspace/,
    )
    if (id !== "workspace")
      assert.doesNotMatch(lane, /secrets\.|environment:|NX_CLOUD_ACCESS_TOKEN/)
  }
  assert.match(job("packages"), /EAU_ONLINE_CONSUMERS=1 node --test scripts\/optional-packages/)
  assert.match(job("browser"), /pnpm build:demo[\s\S]*external-install[\s\S]*pnpm test:browser/)
})

test("the required check rejects failed or cancelled lanes and unplanned skips", () => {
  const gate = job("verify")
  assert.match(gate, /needs: \[plan, workspace, packages, browser\]/)
  assert.match(gate, /if: always\(\)/)
  assert.doesNotMatch(gate, /actions\/checkout|secrets\.|continue-on-error/)
  const ok = {
    PLAN: "success",
    WORKSPACE: "success",
    PACKED: "true",
    EXTERNAL: "true",
    E2E: "true",
    PACKAGES: "success",
    BROWSER: "success",
    GITHUB_EVENT_NAME: "pull_request",
    FULL: "true",
  }
  function check(env, status) {
    const r = runSection("# Begin required check", "# End required check", { ...ok, ...env }, "")
    assert.deepEqual(
      [r.status, r.stdout, r.stderr],
      [status, "", status ? "Verification does not match the plan\n" : ""],
      JSON.stringify(env),
    )
  }
  check({}, 0)
  for (const key of ["PLAN", "WORKSPACE", "PACKAGES", "BROWSER"]) {
    for (const result of ["failure", "cancelled", "skipped", ""]) check({ [key]: result }, 1)
  }
  for (const key of ["PACKED", "EXTERNAL", "E2E", "FULL"]) check({ [key]: "" }, 1)
  const narrow = {
    FULL: "false",
    PACKED: "false",
    EXTERNAL: "false",
    E2E: "false",
    PACKAGES: "skipped",
    BROWSER: "skipped",
  }
  check(narrow, 0)
  const master = {
    ...narrow,
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF: "refs/heads/master",
    GITHUB_REF_PROTECTED: "true",
    FORCED: "false",
    BASE: "a".repeat(40),
  }
  check(master, 0)
  check({ ...master, BASE: "" }, 1)
  check({ ...master, FORCED: "true" }, 1)
  check({ ...master, FORCED: "null" }, 1)
  check({ ...master, GITHUB_REF_PROTECTED: "false" }, 1)
  check({ ...master, GITHUB_REF: "refs/heads/other" }, 1)
  check({ ...master, GITHUB_EVENT_NAME: "workflow_dispatch" }, 1)
  check({ ...master, E2E: "true" }, 1)
  check({ ...narrow, EXTERNAL: "true", BROWSER: "success" }, 0)
  check({ ...narrow, E2E: "true", BROWSER: "success" }, 0)
  check({ ...narrow, PACKED: "true", PACKAGES: "success" }, 0)
  check({ ...narrow, PACKED: "true" }, 1)
  check({ ...narrow, E2E: "true" }, 1)
  check({ ...narrow, EXTERNAL: "true" }, 1)
  check({ ...narrow, FULL: "true" }, 1)
  for (const event of ["push", "workflow_dispatch"]) {
    check({ ...narrow, GITHUB_EVENT_NAME: event }, 1)
    check({ GITHUB_EVENT_NAME: event }, 0)
  }
})

test("partial reruns use the producer attempt and publish only after the required check", () => {
  assert.match(
    job("workspace"),
    /attempt: \$\{\{ github.run_attempt \}\}[\s\S]*name: preview-input-\$\{\{ github.run_attempt \}\}/,
  )
  assert.match(
    job("verify"),
    /# End required check[\s\S]*download-artifact@[a-f0-9]{40}[\s\S]*name: preview-input-\$\{\{ needs.workspace.outputs.attempt \}\}[\s\S]*name: static-site-\$\{\{ github.run_attempt \}\}/,
  )
  assert.doesNotMatch(job("verify"), /run-id:|github-token:/)
})

const releaseWorkflow = readFileSync(
  new URL("../.github/workflows/release.yml", import.meta.url),
  "utf8",
)
const deployWorkflow = readFileSync(
  new URL("../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
)

test("all five artifact downloads fail on digest mismatch", () => {
  const downloads = [ci, releaseWorkflow, deployWorkflow].flatMap((yaml) =>
    yaml.split(/^      - /m).filter((step) => step.includes("actions/download-artifact@")),
  )
  assert.equal(downloads.length, 5)
  for (const step of downloads) assert.match(step, /with:\n          digest-mismatch: error\n/)
})

test("preview and release uploads preserve retry windows and publish provenance outside assets", () => {
  for (const [workflow, days, ids] of [
    [ci, 14, ["upload", "uiupload", "upload"]],
    [releaseWorkflow, 90, ["site", "packages", "official"]],
  ]) {
    const uploads = workflow
      .split(/^      - /m)
      .filter(
        (step) =>
          step.includes("actions/upload-artifact@") && !step.includes("verification-failure-"),
      )
    assert.equal(uploads.length, ids.length)
    for (const [i, upload] of uploads.entries()) {
      const id = ids[i]
      assert.ok(upload.includes(`id: ${id}\n`))
      assert.ok(upload.includes(`retention-days: ${days}\n`))
      assert.match(upload, /if-no-files-found: error/)
      for (const output of ["artifact-url", "artifact-digest"])
        assert.equal(
          workflow.split(`steps.${id}.outputs.${output}`).length - 1,
          ids.filter((value) => value === id).length,
        )
    }
  }
  assert.match(releaseWorkflow, /SOURCE_SHA: .*steps.select.outputs.sha[\s\S]*GITHUB_STEP_SUMMARY/)
})

test("failure diagnostics retain only bounded job outcomes and run identity for seven days", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ci-report-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const diagnostics = job("verify")
    .split(/^      - /m)
    .filter((step) => step.includes("if: failure()"))
  assert.equal(diagnostics.length, 2)
  assert.match(
    diagnostics[1],
    /name: verification-failure-\$\{\{ github.run_attempt \}\}\n          path: \$\{\{ runner.temp \}\}\/verification.json\n          retention-days: 7/,
  )
  const env = {
    RUNNER_TEMP: dir,
    GITHUB_SHA: "a".repeat(40),
    GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "2",
    PLAN: "success",
    WORKSPACE: "failure",
    PACKAGES: "cancelled",
    BROWSER: "skipped",
    GATE: "failure",
    RESTORE: "skipped",
    UPLOAD: "skipped",
    UNRELATED: "not for publication",
  }
  const r = runSection("# Begin failure report", "# End failure report", env, "")
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""])
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "verification.json"), "utf8")), {
    sha: env.GITHUB_SHA,
    run: "123",
    attempt: "2",
    plan: "success",
    workspace: "failure",
    packages: "cancelled",
    browser: "skipped",
    gate: "failure",
    restore: "skipped",
    upload: "skipped",
  })
})

function deliveryReport(t, workflow, label, values) {
  const dir = mkdtempSync(join(tmpdir(), "delivery-report-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, "summary")
  const block = workflow
    .split(`- name: ${label}\n`)[1]
    ?.split("run: |\n")[1]
    ?.split(/^      - |^  \w+:/m)[0]
  assert.ok(block, label)
  const result = spawnSync("bash", ["--noprofile", "--norc", "-euo", "pipefail", "-c", block], {
    encoding: "utf8",
    env: {
      GITHUB_STEP_SUMMARY: path,
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_RUN_ID: "7",
      GITHUB_REPOSITORY: "org/ui",
      ...values,
    },
  })
  assert.deepEqual([result.status, result.stdout, result.stderr], [0, "", ""])
  return readFileSync(path, "utf8")
}

test("release decisions link the CI run, never equate missing decisions with unchanged packages", (t) => {
  const report = (channel, publish, id = "123") =>
    deliveryReport(t, releaseWorkflow, "Summarize release artifacts", {
      SOURCE_SHA: "a".repeat(40),
      CHANNEL: channel,
      VERSION: "0.1.0-beta.1",
      PUBLISH: publish,
      CI_RUN: id,
      SITE_URL: "",
      SITE_DIGEST: "",
      PACKAGES_URL: "",
      PACKAGES_DIGEST: "",
      OFFICIAL_URL: "",
      OFFICIAL_DIGEST: "",
    })
  assert.match(
    report("unstable", "false"),
    /unstable[\s\S]*unchanged[\s\S]*org\/ui\/actions\/runs\/123\)/,
  )
  assert.match(report("beta", "true"), /beta[\s\S]*requested/)
  const unknown = report("", "", "[bad](https://example.org)")
  assert.match(unknown, /undetermined/)
  assert.doesNotMatch(unknown, /unchanged|example.org/)
})

test("publication summaries link only successful npm and GitHub outcomes", (t) => {
  for (const [label, target] of [
    ["Report npm publication", "www.npmjs.com"],
    ["Report GitHub prerelease", "releases/tag/v0.1.0-beta.1"],
  ]) {
    const report = (outcome) =>
      deliveryReport(t, releaseWorkflow, label, {
        VERSION: "0.1.0-beta.1",
        CHANNEL: "beta",
        OUTCOME: outcome,
      })
    assert.ok(report("success").includes(target))
    for (const status of ["failure", "cancelled", "skipped"])
      assert.equal(report(status).includes(target), false)
  }
})

test("delivery reports distinguish skipped, failed, removed and verified destinations", (t) => {
  const report = (env = {}) =>
    deliveryReport(t, deployWorkflow, "Summarize delivery", {
      UPSTREAM: "42",
      ATTEMPT: "3",
      STAGE: "pr-42",
      STATE: "open",
      SHA: "a".repeat(40),
      APPLY: "success",
      CHECK: "success",
      ORIGIN: "https://pr-42-effect-auth-ui-main.example.workers.dev",
      SELECT: "success",
      ...env,
    })
  assert.match(
    report(),
    /org\/ui\/actions\/runs\/42\/attempts\/3[\s\S]*pr-42[\s\S]*\/r\/registry.json/,
  )
  for (const [stage, channel] of [
    ["main", "unstable"],
    ["prod", "beta"],
  ]) {
    const out = report({
      STAGE: stage,
      STATE: "",
      CHECK: "skipped",
      ORIGIN: `https://effect-auth-ui-${stage}.example.workers.dev`,
    })
    assert.ok(out.includes(channel) && out.includes("/r/registry.json"))
  }
  assert.match(report({ STATE: "closed", CHECK: "skipped" }), /removed/)
  assert.match(report({ STAGE: "", APPLY: "skipped" }), /not selected/)
  for (const env of [
    { STATE: "closed" },
    { CHECK: "failure" },
    { APPLY: "cancelled" },
    { APPLY: "failure" },
    { ORIGIN: "https://bad.example.org" },
  ])
    assert.doesNotMatch(report(env), /\/r\/registry.json|bad.example.org/)
})
