import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

const workflow = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8")
const repository = "example/ui"
const repo = { full_name: repository }
const base = { repo, ref: "master" }
const head = { repo, sha: "abc" }
const pr = { number: 42, state: "open", base, head }
const run = {
  id: 7,
  run_attempt: 2,
  name: "CI",
  path: ".github/workflows/ci.yml",
  status: "completed",
  conclusion: "success",
  head_repository: repo,
  head_sha: head.sha,
  event: "push",
  head_branch: "master",
}
const preview = { ...run, event: "pull_request", pull_requests: [pr] }
const close = { ...pr, state: "closed" }
const sha = "a".repeat(40)
const signal = {
  ...run,
  event: "pull_request",
  name: `pr-42@${sha}`,
  path: ".github/workflows/preview-closed.yml",
  display_title: `pr-42@${sha}`,
  pull_requests: [],
}
const delivery = {
  ...run,
  name: "Release",
  path: ".github/workflows/release.yml",
  event: "workflow_run",
}

// Exercise the actual workflow commands with fixture-only GitHub responses.
function select(t, event, live = {}, reason) {
  const dir = mkdtempSync(join(tmpdir(), "eau-stage-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, "event"), JSON.stringify(event))
  writeFileSync(join(dir, "output"), "")
  writeFileSync(
    join(dir, "responses"),
    JSON.stringify({
      "pulls/42": pr,
      "commits/master": { sha: "abc" },
      ...live,
    }),
  )
  const block = workflow.match(/- id: select\n[\s\S]*?run: \|\n((?:          .*\n)+)/)[1]
  const result = spawnSync(
    "bash",
    [
      "--noprofile",
      "--norc",
      "-euo",
      "pipefail",
      "-c",
      `gh() { jq -e --arg path "\${2#repos/example/ui/}" '.[$path]' responses; }\n${block}`,
    ],
    {
      cwd: dir,
      encoding: "utf8",
      env: {
        HOME: dir,
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: repository,
        GITHUB_EVENT_NAME: "workflow_run",
        GITHUB_EVENT_PATH: "event",
        GITHUB_OUTPUT: "output",
      },
    },
  )
  if (reason) assert.equal(result.stdout, `::notice::${reason}\n`)
  return {
    status: result.status,
    output: readFileSync(join(dir, "output"), "utf8"),
    error: result.stderr,
  }
}
const allow = (output) => ({ status: 0, output, error: "" })
const skip = allow("")

test("current master and same-repository open PRs select the matching CI artifact", (t) => {
  assert.deepEqual(select(t, { workflow_run: run }), skip)
  assert.deepEqual(select(t, { workflow_run: delivery }), allow("stage=main\nrun=7\nattempt=2\n"))
  assert.deepEqual(select(t, { workflow_run: preview }), allow("stage=pr-42\nrun=7\nattempt=2\n"))
  for (const change of [
    { head_branch: "other" },
    { head_repository: null },
    { head_sha: "old" },
    { status: "queued" },
    { conclusion: "failure" },
    { event: "push" },
    { path: "other" },
    { name: "Other" },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...delivery, ...change } }), skip)
  for (const change of [
    { pull_requests: [] },
    { pull_requests: [pr, pr] },
    { head_sha: "old" },
    { pull_requests: [{ ...pr, number: "prod" }] },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...preview, ...change } }), skip)
  for (const pull of [
    close,
    { ...pr, base: { ...base, ref: "other" } },
    { ...pr, head: { ...head, sha: "new" } },
    { ...pr, head: { ...head, repo: { full_name: "fork/ui" } } },
  ])
    assert.deepEqual(select(t, { workflow_run: preview }, { "pulls/42": pull }), skip)
})

test("only a still-closed matching PR can be destroyed, even after retargeting", (t) => {
  for (const ref of ["master", "maintenance"]) {
    const pull = { ...close, head: { ...head, sha }, base: { ...base, ref } }
    const event = { workflow_run: signal }
    assert.deepEqual(select(t, event, { "pulls/42": pull }), allow("stage=pr-42\n"))
    assert.deepEqual(select(t, event, { "pulls/42": { ...pull, state: "open" } }), skip)
    for (const change of [
      { path: run.path },
      { event: "push" },
      { conclusion: "failure" },
      { head_repository: null },
      { display_title: "pr-42@not-a-sha" },
      { display_title: `pr-42@${sha} extra` },
    ])
      assert.deepEqual(
        select(t, { workflow_run: { ...signal, ...change } }, { "pulls/42": pull }),
        skip,
      )
    for (const change of [
      { number: 43 },
      { head: { sha, repo: { full_name: "fork/ui" } } },
      { base: { repo: { full_name: "other/app" } } },
    ])
      assert.deepEqual(select(t, event, { "pulls/42": { ...pull, ...change } }), skip)
    assert.deepEqual(
      select(t, event, { "pulls/42": { ...pull, head: { ...head, sha: "new" } } }),
      skip,
    )
  }
})

test("only the successful manual release workflow can supply a production site", (t) => {
  const official = { ...delivery, event: "workflow_dispatch" }
  assert.deepEqual(select(t, { workflow_run: official }), allow("stage=prod\nrun=7\nattempt=2\n"))
  for (const change of [
    { name: "CI" },
    { path: run.path },
    { head_repository: null },
    { head_branch: "other" },
    { conclusion: "failure" },
  ])
    assert.deepEqual(select(t, { workflow_run: { ...official, ...change } }), skip)
  assert.deepEqual(select(t, { workflow_run: { ...run, event: "workflow_dispatch" } }), skip)
})

test("trusted delivery is opt-in, read-only and serializes cleanup with updates", () => {
  for (const pattern of [
    /workflows: \[CI, Release, Preview closed\]/,
    /github\.event\.workflow_run\.path == '\.github\/workflows\/preview-closed\.yml'/,
    /\.workflow_run\.path == "\.github\/workflows\/preview-closed\.yml"/,
    /workflow_run.event == 'pull_request' && 'previews'/,
    /queue: max/,
    /vars.ALCHEMY_ENABLED == 'true'/,
    /ref: refs\/heads\/master/,
    /cancel-in-progress: false/,
    /actions\/download-artifact@[a-f0-9]{40}/,
    /run-id: \$\{\{ steps.select.outputs.run \}\}/,
  ])
    assert.match(workflow, pattern)
  const [deploy, comment] = workflow.split("\n  comment:\n")
  assert.doesNotMatch(
    deploy,
    /pull_request_target|github.event.pull_request.head.ref|: write|cache: pnpm/,
  )
  assert.match(comment, /needs: deliver/)
  assert.match(comment, /pull-requests: write/)
  assert.doesNotMatch(comment, /checkout|CLOUDFLARE|secrets\.|download-artifact/)
  const relay = readFileSync(
    new URL("../.github/workflows/preview-closed.yml", import.meta.url),
    "utf8",
  )
  assert.match(relay, /pull_request:\s+types: \[closed\]/)
  assert.match(relay, /permissions: \{\}/)
  assert.doesNotMatch(relay, /uses:|secrets\.|environment:|pull_request_target/)
})

test("UiContext ingestion is independent, trusted and requires a verified download by ID", () => {
  const job = workflow.split("\n  uicontext:\n")[1]?.split("\n  comment:\n")[0]
  assert.ok(job)
  for (const expected of [
    "vars.ALCHEMY_ENABLED == 'true'",
    "github.ref == 'refs/heads/master'",
    "workflow_run.event == 'pull_request'",
    "workflow_run.path == '.github/workflows/ci.yml'",
    "ref: refs/heads/master",
    "persist-credentials: false",
    "--ignore-scripts",
    "node scripts/prepare-uicontext.mjs select",
    "artifact-ids: ${{ steps.ui.outputs.id }}",
    "run-id: ${{ github.event.workflow_run.id }}",
    "digest-mismatch: error",
    "node scripts/prepare-uicontext.mjs stage",
  ])
    assert.ok(job.includes(expected), expected)
  for (const [, action] of job.matchAll(/uses: (.+)/g)) assert.match(action, /@[a-f0-9]{40}$/)
  assert.doesNotMatch(job, /needs:|: write|alchemy deploy|alchemy destroy/)
  assert.match(job, /environment: preview/)
  const [ingest, mutation] = job.split("      - name: Reconcile public UiContext")
  assert.doesNotMatch(ingest, /secrets\.|CLOUDFLARE|git (checkout|switch|merge|worktree)/)
  assert.ok(ingest.includes("[[ $BASE =~ ^[a-f0-9]{40}$ && $HEAD_SHA =~ ^[a-f0-9]{40}$ ]]"))
  assert.ok(
    ingest.includes(
      'fetch --no-tags --no-write-fetch-head --refmap= --unshallow origin "$BASE" "$HEAD_SHA"',
    ),
  )
  assert.match(
    ingest,
    /vars.UICONTEXT_ENABLED == 'true' && github.event.workflow_run.path == '.github\/workflows\/preview-closed.yml'/,
  )
  assert.match(
    ingest,
    /if: github.event.workflow_run.name == 'CI'[\s\S]*prepare-uicontext.mjs select/,
  )
  const backend = ingest.split("- name: Build protected UiContext backend")[1]
  assert.match(
    backend,
    /if: vars.UICONTEXT_ENABLED == 'true' && steps.ui.outputs.id != ''[\s\S]*--filter @effect-auth-ui\/example-uicontext\.\.\./,
  )
  assert.deepEqual(
    backend
      .trim()
      .split("\n")
      .slice(-6)
      .map((line) => line.trim()),
    [
      "mkdir apps/example-uicontext/src/auth",
      "cp -R registry/server/. apps/example-uicontext/src/auth/",
      "mkdir -p apps/example-uicontext/src/ui/auth/account",
      "cp registry/ui/effect-auth-ui/account/profile.ts apps/example-uicontext/src/ui/auth/account/",
      "cp registry/ui/effect-auth-ui/localization.ts apps/example-uicontext/src/ui/auth/",
      "NX_NO_CLOUD=true pnpm build:demo",
    ],
  )
  assert.match(
    mutation,
    /vars.UICONTEXT_ENABLED == 'true' && \(steps.stage.outputs.directory != '' \|\| github.event.workflow_run.path == '.github\/workflows\/preview-closed.yml'\)/,
  )
  assert.match(mutation, /UI_DIRECTORY: \$\{\{ steps.stage.outputs.directory \}\}/)
  assert.match(mutation, /secrets.CLOUDFLARE_API_TOKEN[\s\S]*node scripts\/deliver-uicontext.mjs/)
})

test("a later master merge must not cancel an approved beta or redeploy stale main", (t) => {
  const later = { "commits/master": { sha: "later" } }
  assert.deepEqual(
    select(
      t,
      { workflow_run: delivery },
      later,
      "Skipped: master has advanced or could not be confirmed",
    ),
    skip,
  )
  const official = { ...delivery, event: "workflow_dispatch" }
  assert.deepEqual(
    select(t, { workflow_run: official }, later),
    allow("stage=prod\nrun=7\nattempt=2\n"),
  )
})

test("one bot comment follows the live preview and never edits a user comment", (t) => {
  const block = workflow.match(
    /- name: Update preview comment[\s\S]*?run: \|\n((?:          .*\n)+)/,
  )[1]
  const dir = mkdtempSync(join(tmpdir(), "eau-comment-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const origin = "https://pr-42-effect-auth-ui-main.example.workers.dev"
  function notify(state, live, comments) {
    writeFileSync(join(dir, "pull"), JSON.stringify({ ...pr, state: live, head: { ...head, sha } }))
    writeFileSync(join(dir, "pages"), JSON.stringify(comments))
    const mock = `gh() {
      case "$2" in
        repos/example/ui/pulls/42) jq . pull ;;
        --paginate) jq . pages ;;
        --method) printf '%s %s %s\\n' "$3" "$4" "$6" ;;
        *) exit 9 ;;
      esac
    }`
    const result = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-euo", "pipefail", "-c", `${mock}\n${block}`],
      {
        cwd: dir,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          GITHUB_REPOSITORY: repository,
          STAGE: "pr-42",
          SHA: sha,
          STATE: state,
          ORIGIN: origin,
          GITHUB_RUN_ID: "71",
          RESULT: "success",
          CI_RUN: "7",
          CI_ATTEMPT: "2",
          COUNT: state === "open" ? "2" : "",
        },
      },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, "")
    return result.stdout
  }
  const marker = "<!-- eau-preview -->"
  const human = { id: 4, user: { login: "contributor" }, body: marker }
  const pages = [[human], [{ ...human, id: 5, user: { login: "github-actions[bot]" } }]]
  const created = notify("open", "open", [[human]])
  assert.ok(created.startsWith(`POST repos/example/ui/issues/42/comments body=${marker}`))
  assert.ok(created.includes(origin + "/r/registry.json") && created.includes(sha.slice(0, 7)))
  assert.equal(
    notify("open", "open", pages),
    created.replace(
      "POST repos/example/ui/issues/42/comments",
      "PATCH repos/example/ui/issues/comments/5",
    ),
  )
  assert.equal(notify("closed", "open", pages), "")
  assert.equal(notify("open", "closed", pages), "")
  assert.equal(notify("closed", "closed", []), "")
  const removed = notify("closed", "closed", pages)
  assert.ok(removed.startsWith("PATCH repos/example/ui/issues/comments/5"))
  assert.ok(removed.includes("removed") && !removed.includes(origin))
})

test("announce only a reachable preview with the deployed registry", (t) => {
  const block = workflow.match(
    /- name: Verify public preview[\s\S]*?run: \|\n((?:          .*\n)+)/,
  )[1]
  const dir = mkdtempSync(join(tmpdir(), "eau-url-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const registry = JSON.stringify({ items: [{ name: "a" }, { name: "b" }] })
  writeFileSync(join(dir, "registry.json"), registry)
  const mock = `curl() {
    local output=/dev/stdout report=false
    while [[ $# -gt 1 ]]; do
      if [[ $1 == --output ]]; then output=$2; fi
      if [[ $1 == --write-out ]]; then report=true; fi
      shift
    done
    case "$1" in
      https://pr-42.example/) code=$HOME_STATUS ;;
      https://pr-42.example/r/registry.json)
        printf '%s' "$REGISTRY" > "$output"
        code=$REGISTRY_STATUS ;;
      *) exit 9 ;;
    esac
    if [[ $report == true ]]; then printf '%s' "$code"; fi
    if [[ $code == 404 ]]; then return 22; fi
  }`
  for (const [home, status, served, ok] of [
    ["302", "200", registry, false],
    ["404", "200", registry, false],
    ["200", "302", registry, false],
    ["200", "200", "old", false],
    ["200", "200", registry, true],
  ]) {
    writeFileSync(join(dir, "output"), "")
    const result = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-euo", "pipefail", "-c", `${mock}\n${block}`],
      {
        cwd: dir,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          HOME_STATUS: home,
          REGISTRY_STATUS: status,
          REGISTRY: served,
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: join(dir, "output"),
          EXPECTED: join(dir, "registry.json"),
          ORIGIN: "https://pr-42.example",
        },
      },
    )
    assert.equal(result.status, home === "404" ? 22 : ok ? 0 : 1)
    assert.equal(result.stdout, "")
    assert.equal(result.stderr, "")
    assert.equal(readFileSync(join(dir, "output"), "utf8"), ok ? "count=2\n" : "")
  }
})
