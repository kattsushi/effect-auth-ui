# Deliver the static site with Alchemy

Delivery is **off by default**. [CI](../.github/workflows/ci.yml) checks the workspace and stages docs at `/` and the registry at `/r/`. Only [Alchemy](../.github/workflows/deploy.yml) changes Cloudflare. Neither workflow publishes npm packages or deploys the SQL-backed examples.

## Verify locally without a cloud account

From the repository root, with Node 26 and pnpm 11.20.0:

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies --ignore-scripts
pnpm peers check
pnpm audit
pnpm exec tsc -p tsconfig.alchemy.json
node --test scripts/{alchemy,deploy,prepare-site}.test.mjs
node -e 'import("./alchemy.run.ts")'
```

Do not run `alchemy plan`, `dev`, `deploy` or `destroy` as a local smoke test. Even planning can bootstrap remote state. `Cloudflare.state()` shares persistent state across runners. The stack name, account and stage identify that state; changing any of them can strand resources.

There is one [stack](../alchemy.run.ts) and one workspace lockfile. Alchemy beta.87 uses the workspace Effect 4.2.1. Keep `unenv` aligned with the Cloudflare preset. Check the stack import, not just `--help`, after upgrades. The Worker accepts prebuilt assets; a second `Website.Astro` or `StaticSite` build would execute project code with deployment credentials.

## Before enabling delivery

1. Keep `master` as the protected default branch. Review workflow, lockfile, asset preparation and `alchemy.run.ts` changes as privileged code. Configure GitHub environments `preview`, `main` and `prod`, each limited to `master`. Require independent approval for `prod` and prevent self-approval. Do not enable promotion without these controls.
2. Review the [public launch gates](../docs/community-preview.md), including emitted asset notices and availability of the exact public npm versions referenced by the registry. Every workers.dev site is public; `noindex` is not access control. Keep the switch off while the registry points to unpublished packages.
3. Approve the Cloudflare accounts, workers.dev subdomains, costs, state bootstrap and least-privilege API tokens separately. Keep production separate. Use the same non-production Cloudflare account and workers.dev subdomain for `main` and `preview`: previews require the parent Worker. For each environment set variables `CLOUDFLARE_ACCOUNT_ID` and `WORKERS_SUBDOMAIN` (one label, not a URL) and **environment secret** `CLOUDFLARE_API_TOKEN`. Never put deployment credentials in repository-wide secrets or PR builds. Verify Alchemy's [Cloudflare state setup](https://alchemy.run/) for each account before unattended use.
4. Only then set repository variable `ALCHEMY_ENABLED` to `true`. A new eligible CI run retains `static-site-<attempt>` for 14 days. Older runs have no artifact. Run CI on a `master` push first to create the parent Worker. Validate one disposable preview and its deletion before relying on automation.

## Routes and rollback

- A successful same-repository PR targeting `master` creates a [native preview](https://alchemy.run/cloudflare/compute/previews) of `main` at `https://pr-<number>-effect-auth-ui-main.<subdomain>.workers.dev`. A later successful commit updates it. Closing or merging, even after a base-branch change, destroys only its `pr-<number>` stage, using trusted `master` code and remote state, not the PR checkout. Forks receive checks only. Stale heads, ambiguous PR associations and reopened PR cleanup are skipped.
- Successful CI on the current `master` push updates `effect-auth-ui-main` in stage `main`. Alchemy retains permanent Workers on removal; this preserves the resource, not its state tracking. Both non-production stages set `X-Robots-Tag: noindex`. There is no SPA fallback for missing registry items.
- For `prod`, manually run **Alchemy** on `master` with a published stable `vX.Y.Z` GitHub release tag and the successful **push** CI run ID for that exact commit. Check the run and tag before approving the `prod` environment. The worker is `effect-auth-ui-prod`. No beta or generic CI dispatch promotes production.

The deployment job downloads only that run's static artifact outside the trusted checkout. It validates the file tree and sets the registry homepage before upload. On workers.dev the docs derive their installation URLs from the browser origin without patching built scripts. It never runs code from the artifact. Use a fresh master push to roll back integration, or promote a previous approved stable release while its matching artifact remains available. If the artifact expired, stop and prepare a new reviewed release. To retry failed cleanup, rerun the original close workflow after checking that the PR is still closed and the account is unchanged. Disabling the repository switch stops new deliveries, not running jobs, and does not remove existing Workers.
