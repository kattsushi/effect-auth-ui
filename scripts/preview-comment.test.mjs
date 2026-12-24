import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"

const workflow = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8")
const job = workflow.split("\n  comment:\n")[1]
const block = job.split("run: |\n")[1].replace(/^          /gm, "")
const sha = "a".repeat(40)
const origin = "https://pr-42-effect-auth-ui-main.example.workers.dev"
const repo = { full_name: "example/ui" }
const pull = { number: 42, state: "open", head: { sha, repo }, base: { ref: "master", repo } }
const marker = "<!-- eau-preview -->"
const github = "https://github.com/example/ui"
const patch = `PATCH repos/example/ui/issues/comments/5 body=${marker}`
const identity = `Environment: \`pr-42\` · Commit: [\`aaaaaaa\`](${github}/commit/${sha})`
const deployment = `[View deployment](${github}/actions/runs/71)`

function notify(env = {}, live = pull) {
  const mock = `gh() {
    case "$2" in
      repos/example/ui/pulls/42) printf '%s' "$LIVE" ;;
      --paginate) [[ $3 == --slurp && $4 == repos/example/ui/issues/42/comments?per_page=100 ]] || exit 9
        printf '%s' '[[],[{"id":5,"user":{"login":"github-actions[bot]"},"body":"${marker} old link"}]]' ;;
      --method) printf '%s %s %s\\n' "$3" "$4" "$6" ;;
      *) exit 9 ;;
    esac
  }`
  const result = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-euo", "pipefail", "-c", `${mock}\n${block}`],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: repo.full_name,
        GITHUB_RUN_ID: "71",
        CI_RUN: "7",
        CI_ATTEMPT: "2",
        COUNT: "2",
        RESULT: "success",
        STAGE: "pr-42",
        SHA: sha,
        STATE: "open",
        ORIGIN: origin,
        LIVE: JSON.stringify(live),
        ...env,
      },
    },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, "")
  return result.stdout
}

test("ready comment separates verified resources from actions and shows the exact CI attempt", () => {
  assert.equal(
    notify(),
    `${patch}
### Preview ready

This public preview is isolated from production. It updates after each successful deployment and is removed when this PR closes or merges.

| Resource | Status | Action |
| --- | --- | --- |
| Documentation | Ready | [Open docs](${origin}/) |
| Registry | Verified (2 items) | [View registry](${origin}/r/registry.json) |
| CI | Passed | [View checks](${github}/actions/runs/7/attempts/2) |
| Deployment | Succeeded | ${deployment} |

${identity}

<details>
<summary>Try the registry with shadcn</summary>

Run this only in a disposable project initialized with shadcn. Review the PR code before installing components.

\`\`\`sh
pnpm dlx shadcn@latest registry add "@effect-auth-ui=${origin}/r/{name}.json"
\`\`\`

</details>
`,
  )
})

test("failed deployment and cleanup replace stale links without claiming success", () => {
  for (const state of ["open", "closed"]) {
    const message =
      state === "open" ? "Preview deployment or verification failed." : "Preview cleanup failed."
    assert.equal(
      notify({ RESULT: "failure", STATE: state, COUNT: "" }, { ...pull, state }),
      `${patch}\n### ${message}\n\n${identity} · ${deployment}\n`,
    )
  }
})

test("cleanup removes the command and links even after retargeting", () => {
  assert.equal(
    notify(
      { STATE: "closed", COUNT: "" },
      { ...pull, state: "closed", base: { repo, ref: "other" } },
    ),
    `${patch}\n### Preview removed.\n\n${identity} · ${deployment}\n`,
  )
})

test("missing probe evidence or an unexpected origin cannot publish a ready comment", () => {
  for (const env of [
    { COUNT: "" },
    { COUNT: "2\nextra" },
    { ORIGIN: origin.replace("42", "43") },
    { RESULT: "cancelled" },
  ])
    assert.equal(notify(env), "")
})

test("failed runs still require the same current PR identity", () => {
  const fork = { full_name: "fork/ui" }
  for (const change of [
    { head: { sha: "new", repo } },
    { head: { sha, repo: fork } },
    { base: { ref: "master", repo: fork } },
    { base: { repo, ref: "other" } },
    { state: "closed" },
  ])
    assert.equal(notify({ RESULT: "failure" }, { ...pull, ...change }), "")
})

test("comment consumes only trusted delivery outputs and upstream run metadata", () => {
  assert.ok(workflow.includes("count: ${{ steps.probe.outputs.count }}"))
  assert.match(job, /!cancelled\(\) && startsWith\(needs.deliver.outputs.stage, 'pr-'\)/)
  assert.match(job, /RESULT: \$\{\{ needs.deliver.result \}\}/)
  assert.match(job, /COUNT: \$\{\{ needs.deliver.outputs.count \}\}/)
  assert.match(job, /CI_RUN: \$\{\{ github.event.workflow_run.id \}\}/)
  assert.match(job, /CI_ATTEMPT: \$\{\{ github.event.workflow_run.run_attempt \}\}/)
})
