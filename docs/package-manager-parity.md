# Keep pnpm until Bun demonstrates parity

Run **Actions → Package manager parity → Run workflow** on a trusted revision.
Compare both job summaries for the same SHA. Repeat on the same revision before
interpreting timings. This manual experiment cannot publish, deploy or change CI,
Node, the checked-in lockfile or npm OIDC.

## Read the result first

- **No parity** means a known guarantee is absent. Bun 1.4.5 is expected to accept
  an invalid peer combination and lacks the separate `pnpm peers check` gate.
  The summary also marks two reproduced Bun-only failures as incompatible,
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

## What the seconds include

Each fresh Ubuntu runner prepares a disposable copy. pnpm uses the committed lock;
Bun resolves a temporary lock from the same manifests, both catalogs and unflattened
scoped overrides. Only the copied core prepack hook switches to `bun run build`.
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
