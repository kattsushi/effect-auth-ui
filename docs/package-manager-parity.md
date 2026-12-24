# Keep pnpm until Bun demonstrates parity

Run **Actions → Package manager parity → Run workflow** on a trusted revision.
Compare all four job summaries for the same SHA. Repeat on the same revision before
interpreting timings. This manual experiment cannot publish, deploy or change CI,
Node, the checked-in lockfile or npm OIDC.

## Read the result first

- **No parity** means a known guarantee is absent. Bun 1.4.5 is expected to accept
  an invalid peer combination natively. The additional Node check must reject that
  exact combination before the benchmark can continue. A successful compensating
  check does not change Bun's own install semantics.
  The summary also marks two previously observed failures as incompatible,
  with the child exit code: Astro cannot load the Satteri native binding during
  prerendering, or Nx cannot resolve the distribution registry executor. These
  are failed builds, not passing parity checks, even if the measurement succeeds.
  Do not compare failed build times against successful builds.
- **Benchmark failed** means a required check failed or the run was incomplete.
  A pnpm baseline regression, unexpected probe error, failed audit, changed lock
  or missing override fails the job. Don't compare incomplete totals. The summary
  identifies the phase; child output is not published or saved as an artifact.
- **Checks passed** is not migration approval. Require equivalent policy enforcement
  and repeatable full-pipeline savings before reconsidering pnpm 11.20.0.

## Who runs what

- **Bun or pnpm** resolves and installs packages, runs policy probes and audit,
  and packs Core. Each job installs its tools outside the workspace
  and calls it by absolute path. The Bun copy adds `@effect-auth-ui/distribution`
  as a root `workspace:*` dev dependency so Nx can resolve the registry executor.
- **Node runs Nx** in all three copies. Starting Nx with Node alone isn't enough:
  inferred package targets can call `bun run` or `pnpm run`, even for a dependency
  of `docs:build`. The copies use `nx:run-commands` with project working directories
  and explicit Node CLI entry points for library and playground builds and types.
  Both pnpm/Node and Bun/Node run Vitest with Node. Both pnpm/Bun and Bun/Bun
  launch the same Vitest CLI via `parity-bun` (Bun 1.4.5), not `bun test`.
  Nx still schedules dependencies. The docs target runs Astro under Node;
  the registry executor and standalone consumer also use Node.
- **Core prepack** calls Node for the package's TypeScript CLI and license step,
  not a package-manager build script. The benchmark checks the source scripts
  before adapting them. PATH guards reject ordinary `bun`, `bunx`, `pnpm` and
  `pnpx` lookups; they aren't a sandbox or a trace of every subprocess. Native
  tools and bindings are still required.

The disposable Bun docs manifest also declares `satteri@0.10.5`, matching
Starlight’s tab processor. Without a direct dependency, the prerender chunk
tries to resolve a native binding from the generated site rather than the
wrapper’s own dependency directory. No platform-specific package, Vite override
or replacement Markdown pipeline is needed. Recheck this pin on Starlight updates.

## Installed peer policy

Compare **pnpm/Node** with **Bun/Node** to keep all JavaScript tasks on Node.
The second label denotes the Vitest runtime, not the Nx runtime. Tool installation
includes a pinned `semver` outside the repository; no package being tested supplies
its own validator.

The Bun lanes inspect each frozen install before running tasks, and inspect the
standalone Core consumer before import. Starting at the root and each workspace,
`scripts/pm-peers.mjs` follows installed dependency links and checks each distinct
physical context using Node lookup paths. Missing required peers, installed peers
outside their declared ranges (including optional ones), unreadable manifests and
missing required dependencies fail the job. An absent optional peer is allowed.
These checks cover the installed platform, not uninstalled lockfile variants.
The pnpm lanes retain both strict installation and `pnpm peers check`.

In the disposable Bun root only, `@astrojs/compiler-rs@0.5.3` satisfies the optional
`^0.5.0` peer of `oxfmt@0.82.0`. Astro resolves its own `^0.6.0` dependency. Do not
force either version globally. Recheck this extra pin when upgrading the formatter.

## What the seconds include

Each fresh Ubuntu runner prepares a disposable copy. pnpm uses the committed lock;
Bun resolves a temporary lock from the same manifests, both catalogs and unflattened
scoped overrides plus the temporary executor, formatter peer and Satteri dependencies.
The resolved graphs may differ. The report checks installed catalog pins and override
edges rather than assuming policy support from successful parsing.

Cold starts with a new package store. Warm uses that store in a second clean copy,
not existing `node_modules`. Both installs are frozen and isolated with install scripts
blocked, including nx and workerd. Bun uses a 24-hour age floor without broadening
pnpm's version-specific exceptions. A separate negative probe uses an extreme age
floor with a positive control. It does not prove equivalent provenance or trust policy.

Elapsed time includes preparation, probes, both installs and one uncached verification
pass on the warm tree, not runner startup or tool setup. Compare install rows separately.
The sample covers audit, Nx library/playground builds, types and tests, docs, registry
and a standalone packed-core Node import. It does not replace browser checks, the full
consumer matrix, release verification or a complete CI timing comparison.

## Optional remote measurement

Leave **reader** and **remote** off to compare installation and uncached tasks without Cloud.
Compare pnpm/Node against pnpm/Bun first to isolate the test runtime. Compare dependency
managers within the same runtime; do not attribute compiler or install differences
to Vitest.

Select at most one mode on a manual dispatch from protected `master`:

**reader** uses the checked-in workspace and `ci-verification` with `NX_CLOUD_ENABLED=true`.
Before dispatch, confirm `NX_CACHE_READ` is the existing **read-only** CI token for that
workspace and review the exact revision and dependencies. Tasks inherit the reader
only during the Cloud measurement, not installation. The script cannot verify token
permissions. [Nx documents](https://nx.dev/docs/kb/access-tokens) that read-only
results are isolated to the CI execution. Both phases request the same execution
and run group per run, attempt and lane. The hash salt is not an access control.
If scoped restoration is unavailable, the measurement fails without retrying with
a writer. Even a successful restore proves neither token permissions nor parity.

**remote** requires a separate private Nx Cloud workspace with anonymous access
disabled. Restrict the GitHub `nx-benchmark` environment to protected `master`,
require review, and configure `NX_BENCHMARK_ID` with workspace-specific write and
read-only access for the respective steps. Never use production credentials.
Review the exact revision and dependencies: tasks can inherit their step's access.

Both modes can consume Nx Cloud credits. No distributed execution is requested.
Each job reserves the untouched cold install for two extra Nx invocations. Run, attempt,
profile, versions and lock inputs separate cache entries. The first step requires
0/15 hits. The second moves the five build outputs aside and uses a fresh local cache
and workspace-data directory on the same machine. It requires all 15 named tasks to
report remote hits and the restored files to match by SHA-256. Missing evidence,
partial restores or changed Nx log formats fail the measurement. These times exclude
installation and file verification, and do not estimate billed credits.

### Diagnose a reader failure

Read the failing step's log. For example, `Nx Cloud reader warm failed: cache summary.`
means the task headings passed but the aggregate cache line was missing, duplicated
or unexpected. `task evidence` checks the exact task list and remote markers.
`Nx execution` means the CLI could not start or finish successfully. `output snapshot`
checks the build files; `output comparison` checks them against the cold snapshot.
Other checkpoints identify preflight, workspace configuration, phase preparation
or writing the job summary. The checkpoint identifies where verification stopped,
not why. Do not infer a permission problem or grant write access. The benchmark
never prints child output or assertion details.
