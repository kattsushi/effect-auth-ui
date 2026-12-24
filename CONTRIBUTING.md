# Contributing to Effect Auth UI

For suspected vulnerabilities, follow [the security policy](SECURITY.md) instead
of opening an issue or pull request.

## Set up a local checkout

Start a branch from `master`. Use Node.js 24.11 or later in the 24.x line,
or Node.js 26, with pnpm 11.20.0. From the repository root, run:

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check
```

`pnpm check` builds and tests Core, Account, Admin and Organizations via Nx, checks conventions, then runs
type checks, linting, formatting checks, playground tests and the documentation
build. It does not run browser tests or build both
installed examples.

## Effect imports and tests

Import each Effect module by its public path. Use a descriptive namespace and mark
imports used only for types. Apply the same convention to registry sources, examples
and code snippets. Use `EffectString` when `String` would shadow the native constructor.

```ts
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
```

Use `@effect/vitest` for application and package tests. Return the Effect from
`it.effect` instead of starting a runtime in the test. In Effect 4, `it.effect`
provides a scope and test clock. Use `Effect.acquireRelease` for scoped fixtures,
`it.live` for real time, and plain `it` for synchronous checks or HTTP integration
at a Promise boundary. Keep Playwright for browser journeys and `node:test` for
standalone infrastructure under `scripts/`.

```ts
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

it.effect("decodes the encoded headcount", () =>
  Effect.gen(function* () {
    const count = yield* Schema.decodeEffect(Schema.NumberFromString)("3")
    expect(count).toBe(3)
  }),
)
```

Run `pnpm check:conventions` for fast feedback on static imports and test runners,
then `pnpm check` for type checks and execution. The fast check includes new,
non-ignored files. It does not infer type-only usage; review that when editing imports.

## Check your change

- **Documentation:** run `pnpm docs:dev`. Check the affected links, code samples
  and keyboard navigation in both UiContext and effectcn guides.
- **Authentication:** use disposable accounts in the [local playground](apps/playground/README.md).
  Run `pnpm test:browser` with Chromium available. For sign-in changes, check
  that a rejected password is cleared, no session is created, and a successful
  retry survives reload until sign-out.
- **Components and registry:** follow the [registry guide](registry/README.md)
  and test the [installed examples](apps/EXAMPLES.md). Verify the installed
  views rather than substituting the documentation previews.

Add a regression test for behavior changes. Keep credentials out of models,
messages, logs and screenshots. Do not commit local databases, generated
registry output or third-party controls downloaded by the installer.

## Reproduce CI and local staging

`master` always runs `pnpm check`. Only optional consumer tests can be skipped, and
only on protected, non-forced pushes. CI checks the ten most recent successful master
push runs for an earlier ancestor whose five jobs, including packed npm, external
shadcn, browser journeys and the required gate, passed in one attempt. Without that
evidence or a complete diff, it runs every check.

`plan` selects work from the PR merge base or that verified master ancestor.
`workspace`, `packages` and `browser` run
on separate runners using the same frozen install. Only `workspace` can access Nx Cloud.
`verify` checks the plan against the job results. Only unrequested consumer jobs may
be skipped. New pushes supersede older runs for the same PR, never master or manual runs.
Open the job summaries for scope, elapsed time and results, and each job for step durations.

For internal previews, `workspace` saves `preview-input-<attempt>` for 14 days. After
verification, `verify` restores the producer's artifact from the same run and uploads
`static-site-<current attempt>` for Alchemy. If the input has expired, rerun all jobs.

The workspace, verify and Release summaries link each uploaded site or package archive
and identify its source commit, producing run, attempt and SHA-256. Download steps fail
on digest mismatch. Each digest identifies one ZIP, not its extracted files: a repacked
preview may have a different digest. Release retains site, npm and official archives for
90 days. Retry publication from the original build, never from PR artifacts. If those
archives expire, stop and reconcile published versions before planning a new release.

On failure, `verify` retains `verification-failure-<attempt>` for seven days. Its JSON
contains only the commit, run, attempt and job or step outcomes. Inspect failed steps
in Actions for details. Do not attach raw logs, browser traces or screenshots.

### Follow a delivery

Start with the Release build summary. It links the upstream CI run and distinguishes
an unchanged npm payload from a publication request. Check `publish` for the actual
npm outcome and `official` for the manual GitHub prerelease. An unchanged payload
can still ship documentation through Alchemy.

The Alchemy summary links the upstream attempt and shows the stage and apply result.
For a skipped selection, open the selection step for its notice. Jobs skipped before
starting have no summary: check the workflow trigger and opt-in conditions. A preview
link appears only after public verification. Cleanup reports removal instead.

### Workflow lint

CI checks the verification, benchmark and preview-close workflows with SHA-256-pinned
actionlint 1.7.12. To reproduce locally with actionlint and ShellCheck on `PATH`:

```bash
actionlint .github/workflows/{ci.yml,package-manager-parity.yml,preview-closed.yml}
node --test scripts/ci*.test.mjs scripts/release*.test.mjs scripts/deploy.test.mjs
```

Release and Alchemy keep their contract tests: this actionlint version does not parse
`concurrency.queue`. Do not remove the delivery queues to satisfy the linter.

[CI](.github/workflows/ci.yml) requires `verify` on every PR. Add a [version plan](docs/releases.md) with migration guidance for consumer changes, including editable adapters. Release preparation consumes these plans and updates the changelog.

Nx selects library checks from the merge base. To inspect additional PR checks locally:

```sh
git diff --no-renames --name-only -z "$(git merge-base master HEAD)" HEAD | node scripts/ci-select.mjs
```

- `apps` lists Nx `ci-check` targets: docs type checking, or both apps’ type checks and playground tests.
- Library changes exercise packed npm, external shadcn and playground browser consumers. Example and distribution changes exercise shadcn; playground source changes exercise its browser journeys. Docs and infrastructure alone need no online consumer installs.
- Shared inputs, registry changes, unknown or empty diffs and manual runs get full checks.
- To inspect master selection, use the verified SHA instead of the PR merge base and append `--master` to the selector command. Only `docs/` and files under `src/` in docs, playground and the two example apps qualify. Release notes and the examples stamped by `scripts/release-channel.mjs` always run all consumers, as do any changes to other paths, including added, changed or deleted version plans and changelog entries.

Every run checks peers, audit, conventions, lint, formatting, infrastructure and release contracts. Selective PRs use `pnpm check:global` for the workspace checks. Both apps still build for license checks and CI stages the docs and registry even when browser tests are unnecessary.

GitHub caches the pnpm store by lockfile, not installed dependencies or `.nx/cache`. Nx reuses local deterministic tasks within a runner. Keep live registry installs, audits, browser journeys and release operations uncached. Use `NX_SKIP_NX_CACHE=true` for a fresh database exercise.
Start from a fresh checkout with Git, Node.js 26 and pnpm 11.20.0. The Ubuntu
24.04 runner needs network access for packages, audit advisories, published
UiContext sources and Chromium. CI installs only the headless shell and checks
that Chromium launches. If the probe exits with 42, run
`pnpm --filter ./apps/playground exec playwright install-deps chromium` once
(may require sudo), then rerun the probe. Stop on any other error or a failed retry.

After the frozen strict-peer install above, run:

```sh
pnpm peers check
pnpm audit
pnpm check
pnpm exec tsc -p packages/distribution
node --test scripts/release*.test.mjs scripts/ci*.test.mjs
node --test scripts/registry.test.mjs scripts/*notices*.test.mjs
EAU_ONLINE_CONSUMERS=1 node --test scripts/optional-packages.test.mjs
pnpm --filter ./apps/playground exec playwright install --only-shell chromium
node scripts/ci-chromium.mjs
node --test scripts/external-install.test.mjs
pnpm test:browser
node --test scripts/alchemy.test.mjs scripts/deploy.test.mjs scripts/prepare-site.test.mjs
node --test scripts/demo-gateway.test.mjs scripts/demo-challenge.test.mjs infra/private-uicontext/*.test.mjs
pnpm exec tsc -p tsconfig.alchemy.json
```

The registry tests check both variants, aliases, destination safeguards, the
published UiContext fix and pinned Stack Effect inputs. They do not need installed
examples. The external install test runs both independently installed examples in Chromium; `pnpm test:browser` covers the playground. The separate
`scripts/verify-offline.sh` exercise needs a warm store and working Git hooks.

Only after all checks pass, the last Bash step compares both build licenses
with `LICENSE`, checks for nonempty notices and stages shared docs and the
owned shadcn registry in a fresh temporary directory. It checks the docs
entry page and registry manifest and rejects installed previews. Run that
step locally with `GITHUB_OUTPUT` set to a scratch file to inspect `$stage`. No playground build, installed controls or
Stack Effect catalog is staged. Only enabled internal previews retain site artifacts. CI never deploys or publishes packages.

## Deployment boundary

The separate [Alchemy workflow](docs/deployment.md) owns deployments and is disabled by default. CI checks one static directory: docs at `site/` and registry JSON at `site/r/`. Nx prepares versions and release notes; it does not choose a deployment target. Never deploy a PR from this verification workflow.

- Eligible pull requests: isolated `pr-<number>` preview. After deployment, a single bot comment links to the verified docs and registry. Closing a PR triggers [cleanup](docs/deployment.md#pr-preview-lifecycle) of only that preview when delivery is enabled. Forks receive verification only.
- Green `master`: [Release](docs/release-channels.md) publishes `unstable` before integration stage `main` when enabled. This is an environment, not a branch rename.
- Approved manual beta release: stage `prod`, from the verified release artifact only. A manual CI run or a push to `master` cannot promote production.

No provider account, state backend or environment credentials are configured here. The interactive SQL-backed demos are not part of this static handoff.

## Optional remote cache on GitHub Actions

GitHub Actions remains the runner. Nx Cloud is off by default. Only library and shared checks opt in. Installs, audits, release planning, live registry and consumer checks, and browser runs get no cache token. No Nx Agents or self-healing commands are used.

Before enabling [Nx Cloud Hobby](https://nx.dev/pricing):

1. Protect `master` and review which build outputs and terminal logs can be shared. Never cache secrets, private data or unredacted diagnostics. Create a workspace with anonymous access disabled and separate [CI tokens](https://nx.dev/docs/kb/access-tokens). Don't commit a token or add it to `nx.json`.
2. Create the GitHub environment `nx-cache-writer`, allow only the `master` branch (no tags), and store the **read-write** token there as `NX_CACHE_WRITE`. Never set it as a repository or organization secret. CI uses environments for access control, not deployments.
3. Use the separate `ci-verification` environment for `NX_CACHE_READ` (**read-only**). Only enable reads if you trust same-repository contributors with the shared outputs and token. This token cannot update the global cache. Leave it unset for local-only PR checks.
4. Set the repository variable `NX_CLOUD_ENABLED=true` last. A protected `master` push can populate the shared cache. A same-repository PR into `master` can reuse it. Forks, Dependabot PRs, manual runs and checks without the required token stay local.

To verify, compare two fresh runners with unchanged task inputs and confirm a **remote** hit in Nx Cloud, not a local replay in the same job. Monitor monthly credits. To disable remote caching, unset `NX_CLOUD_ENABLED` and start a new run. For token or service failures, disable it before retrying; do not skip verification.

## Submit a focused change

Target `master`. Explain the problem, the change and how you verified it.
List any skipped checks or known limitations. Include a short reproduction
for non-sensitive bugs and update the affected guides when behavior changes.

Only contribute work you have the right to share under the [MIT License](LICENSE).
Identify third-party material, preserve its license notices and review the
[third-party notices](THIRD_PARTY_NOTICES.md) before including it.

### CI latency and failure handling

For narrow PRs, Nx first computes the affected `check` task graph locally with no remote cache credentials. Only a valid empty task map skips the remote invocation; app builds and global checks still run. The browser job builds libraries with `pnpm build:demo` before external installs. Keep the Git index available for `git ls-files`.
