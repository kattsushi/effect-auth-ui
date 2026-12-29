import { execFileSync } from "node:child_process"
import { CredentialsFromEnv } from "@distilled.cloud/cloudflare/Credentials"
import * as Alchemist from "alchemy/Alchemist"
import * as Effect from "effect/Effect"
import { reconcilePublicUiContext } from "../infra/example-previews/public-lifecycle.mjs"

export function current({ repository, pr, head }, live) {
  return (
    live.number === pr &&
    live.state === "open" &&
    live.head.sha === head &&
    live.head.repo?.full_name === repository &&
    live.base.repo?.full_name === repository &&
    live.base.ref === "master"
  )
}

if (import.meta.main) {
  const env = process.env
  try {
    if (
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      env.GITHUB_REF !== "refs/heads/master" ||
      env.GITHUB_REF_PROTECTED !== "true" ||
      env.GITHUB_RUN_ATTEMPT !== "1" ||
      env.PR_NUMBER !== "53" ||
      !env.CLOUDFLARE_API_TOKEN
    )
      throw Error("Invalid release")
    const input = {
      action: "release-empty",
      repository: env.GITHUB_REPOSITORY,
      pr: 53,
      head: env.PR_HEAD,
      previewId: env.PREVIEW_ID,
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
      workerId: env.UICONTEXT_WORKER_ID,
      label: env.WORKERS_SUBDOMAIN,
    }
    const isCurrent = () =>
      Effect.sync(() => {
        const data = execFileSync("gh", ["api", `repos/${input.repository}/pulls/${input.pr}`], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        })
        return current(input, JSON.parse(data))
      })
    await Effect.runPromise(
      reconcilePublicUiContext(input, {
        approvedDigest: "6b40e48d881df81f9321a11b93b8a9e306cd3791b17b148a7648b9b5431adf69",
        isCurrent,
        openStore: Alchemist.State.store({ type: "configured", stage: "preview-ownership" }),
      }).pipe(Effect.provide(CredentialsFromEnv), Effect.provide(Alchemist.layer()), Effect.scoped),
    )
  } catch {
    process.exitCode = 1
  }
}
