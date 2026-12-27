import { execFileSync } from "node:child_process"
import {
  appendFileSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
} from "node:fs"
import { join } from "node:path"
import { parse } from "parse5"

const positive = (n) => Number.isSafeInteger(n) && n > 0
const success = (item) => item.status === "completed" && item.conclusion === "success"

export function selectUiContext(run, repo, api) {
  const { id, run_attempt, head_sha, pull_requests } = run
  const pr = pull_requests?.[0]
  if (
    !success(run) ||
    run.name !== "CI" ||
    run.path !== ".github/workflows/ci.yml" ||
    run.event !== "pull_request" ||
    run.head_repository?.full_name !== repo ||
    !positive(id) ||
    !positive(run_attempt) ||
    !/^[a-f0-9]{40}$/.test(head_sha) ||
    pull_requests?.length !== 1 ||
    !positive(pr.number) ||
    pr.head.sha !== head_sha ||
    pr.base.ref !== "master"
  )
    return
  const [current] = api(`pulls/${pr.number}`)
  if (
    current.number !== pr.number ||
    current.state !== "open" ||
    current.head.sha !== head_sha ||
    current.head.repo?.full_name !== repo ||
    current.base.repo?.full_name !== repo ||
    current.base.ref !== "master"
  )
    return
  const path = `actions/runs/${id}`
  const [live] = api(path)
  if (
    live.id !== id ||
    live.run_attempt !== run_attempt ||
    live.head_sha !== head_sha ||
    !success(live)
  )
    return

  // A partial rerun can reuse workspace. Never fall back past a newer failed or skipped producer.
  const jobs = api(`${path}/jobs?filter=all&per_page=100`)
    .flatMap((page) => page.jobs)
    .filter((job) => job.name === "workspace")
    .sort((a, b) => b.run_attempt - a.run_attempt)
  const [job] = jobs
  const attempt = job?.run_attempt
  if (
    !positive(attempt) ||
    attempt > run_attempt ||
    jobs[1]?.run_attempt === attempt ||
    job.run_id !== id ||
    job.head_sha !== head_sha ||
    !success(job)
  )
    throw Error("Invalid workspace")
  function step(name) {
    const matches = job.steps.filter((step) => step.name === name)
    if (matches.length !== 1 || matches[0].status !== "completed")
      throw Error("Invalid workspace step")
    return matches[0].conclusion
  }
  if (step("Build changed UiContext browser assets") !== "success")
    throw Error("Invalid workspace build")
  const upload = step("Retain UiContext browser assets")
  if (upload === "skipped") return
  if (upload !== "success") throw Error("Invalid workspace upload")
  const name = `uicontext-static-${attempt}`
  const artifacts = api(`${path}/artifacts?name=${name}`).flatMap((page) => page.artifacts)
  const [artifact] = artifacts
  if (
    artifacts.length !== 1 ||
    artifact.name !== name ||
    !positive(artifact.id) ||
    artifact.expired !== false ||
    artifact.workflow_run?.id !== id ||
    artifact.workflow_run.head_sha !== head_sha ||
    !/^sha256:[a-f0-9]{64}$/.test(artifact.digest)
  )
    throw Error("Invalid artifact")
  return artifact.id
}

export function prepareUiContext(input, temp) {
  const assets = join(input, "assets")
  const files = new Set(["index.html", "LICENSE", "THIRD_PARTY_NOTICES.txt"])
  if (
    !lstatSync(input).isDirectory() ||
    !lstatSync(assets).isDirectory() ||
    readdirSync(input).some((name) => name !== "assets" && !files.has(name))
  )
    throw Error("Invalid layout")
  for (const name of readdirSync(assets)) {
    if (!/^(?:index|spanish)-[\w-]+\.(?:js|css)$/.test(name)) throw Error("Invalid asset")
    files.add(`assets/${name}`)
  }
  for (const file of files) {
    const stat = lstatSync(join(input, file))
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > 25 * 1024 * 1024)
      throw Error("Invalid file")
  }
  // The producer's raw reference scan would treat commented markup as live HTML.
  const html = new TextDecoder("utf-8", { fatal: true }).decode(
    readFileSync(join(input, "index.html")),
  )
  let entry = false
  function visit(node) {
    for (const { name, value } of node.attrs ?? []) {
      if (name !== "src" && name !== "href") continue
      if (!value.startsWith("/assets/") || !files.has(value.slice(1)))
        throw Error("Invalid asset reference")
      if (
        name === "src" &&
        node.tagName === "script" &&
        node.namespaceURI === "http://www.w3.org/1999/xhtml" &&
        !node.attrs.some((a) => a.name === "nomodule" || a.name === "language") &&
        ["", "module", "text/javascript", "application/javascript"].includes(
          node.attrs.find((a) => a.name === "type")?.value ?? "",
        ) &&
        /^\/assets\/index-[\w-]+\.js$/.test(value)
      )
        entry = true
    }
    node.childNodes?.forEach(visit)
  }
  visit(parse(html))
  if (!entry) throw Error("Invalid client entry")
  const out = mkdtempSync(join(temp, "ui-stage-"))
  mkdirSync(join(out, "assets"))
  for (const file of files) copyFileSync(join(input, file), join(out, file))
  copyFileSync(
    new URL("../infra/workers/demo-challenge.js", import.meta.url),
    join(out, "demo-challenge.js"),
  )
  return out
}

if (import.meta.main) {
  const { GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_OUTPUT, RUNNER_TEMP, UI_INPUT } = process.env
  if (process.argv[2] === "select") {
    const { workflow_run } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"))
    const id = selectUiContext(workflow_run, GITHUB_REPOSITORY, (path) =>
      JSON.parse(
        execFileSync("gh", ["api", "--paginate", "--slurp", `repos/${GITHUB_REPOSITORY}/${path}`], {
          encoding: "utf8",
        }),
      ),
    )
    if (id)
      appendFileSync(
        GITHUB_OUTPUT,
        `id=${id}\ninput=${mkdtempSync(join(RUNNER_TEMP, "ui-input-"))}\n`,
      )
  } else if (process.argv[2] === "stage") {
    appendFileSync(GITHUB_OUTPUT, `directory=${prepareUiContext(UI_INPUT, RUNNER_TEMP)}\n`)
  } else throw Error("Expected select or stage")
}
