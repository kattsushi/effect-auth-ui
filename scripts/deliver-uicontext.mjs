import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync } from "node:fs"
import { CredentialsFromEnv } from "@distilled.cloud/cloudflare/Credentials"
import * as Alchemist from "alchemy/Alchemist"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { reconcilePublicUiContext } from "../infra/example-previews/public-lifecycle.mjs"
import { changedUiContext } from "./uicontext-changes.mjs"

const sha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value)

export async function deliverUiContext(run, env, { pull, changed, reconcile }) {
  const repository = env.GITHUB_REPOSITORY
  if (
    env.CI !== "true" ||
    env.UICONTEXT_ENABLED !== "true" ||
    run.event !== "pull_request" ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    run.head_repository?.full_name !== repository
  )
    return

  const closing = run.path === ".github/workflows/preview-closed.yml"
  const signal = /^pr-([1-9][0-9]{0,14})@([a-f0-9]{40})$/.exec(run.display_title)
  const associated = run.pull_requests?.[0]
  const pr = closing ? Number(signal?.[1]) : associated?.number
  const head = closing ? signal?.[2] : run.head_sha
  if (!Number.isSafeInteger(pr) || pr < 1 || !sha(head)) return
  const base = associated?.base?.sha
  if (
    !closing &&
    (run.name !== "CI" ||
      run.path !== ".github/workflows/ci.yml" ||
      run.pull_requests.length !== 1 ||
      associated.head.sha !== head ||
      associated.base.ref !== "master" ||
      !sha(base) ||
      !env.UI_DIRECTORY)
  )
    return

  const current = () => {
    const live = pull(pr)
    return (
      live.number === pr &&
      live.head.sha === head &&
      live.head.repo?.full_name === repository &&
      live.base.repo?.full_name === repository &&
      (closing ? live.state === "closed" : live.state === "open" && live.base.ref === "master")
    )
  }
  if (!current() || (!closing && changed(base, head) !== true)) return
  if (!env.CLOUDFLARE_API_TOKEN) throw Error("Missing preview credentials")
  const input = {
    repository,
    pr,
    head,
    action: closing ? "close" : "deploy",
    accountId: env.CLOUDFLARE_ACCOUNT_ID,
    workerId: env.UICONTEXT_WORKER_ID,
    label: env.WORKERS_SUBDOMAIN,
  }
  if (!closing)
    Object.assign(input, {
      directory: env.UI_DIRECTORY,
      throttleNamespaceId: Number(env.UICONTEXT_THROTTLE_ID),
      siteKey: env.UICONTEXT_SITE_KEY,
      turnstileSecret: Redacted.make(env.UICONTEXT_TURNSTILE_SECRET),
      ipSalt: Redacted.make(env.UICONTEXT_IP_SALT),
    })
  const receipt = await reconcile(input, () => Effect.sync(current))
  if (!closing && receipt.phase === "ready" && current()) return `https://${receipt.host}/`
}

function reconcile(input, isCurrent) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* Alchemist.State.store({ type: "configured", stage: "preview-ownership" })
      return yield* reconcilePublicUiContext(input, { store, isCurrent })
    }).pipe(Effect.provide(CredentialsFromEnv), Effect.provide(Alchemist.layer()), Effect.scoped),
  )
}

if (import.meta.main) {
  try {
    const { GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY } = process.env
    const { workflow_run } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"))
    const url = await deliverUiContext(workflow_run, process.env, {
      pull: (pr) =>
        JSON.parse(
          execFileSync("gh", ["api", `repos/${GITHUB_REPOSITORY}/pulls/${pr}`], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
          }),
        ),
      changed: changedUiContext,
      reconcile,
    })
    if (url) appendFileSync(GITHUB_STEP_SUMMARY, `[Public UiContext preview](${url})\n`)
  } catch {
    process.exitCode = 1
  }
}
