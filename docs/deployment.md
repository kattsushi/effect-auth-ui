# Deliver the static site with Alchemy

Delivery is **off by default**. [CI](../.github/workflows/ci.yml) checks the workspace and stages docs at `/` and the registry at `/r/`. Only [Alchemy](../.github/workflows/deploy.yml) changes Cloudflare. Neither workflow publishes npm packages or deploys the SQL-backed examples.

## Verify locally without a cloud account

From the repository root, with Node 26 and pnpm 11.20.0:

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies --ignore-scripts
pnpm peers check
pnpm audit
pnpm exec tsc -p tsconfig.alchemy.json
node --test scripts/{alchemy,deploy,preview-comment,prepare-site}.test.mjs
node -e 'import("./alchemy.run.ts")'
```

Do not run `alchemy plan`, `dev`, `deploy` or `destroy` as a local smoke test. Even planning can bootstrap remote state. `Cloudflare.state()` shares persistent state across runners. The stack name, account and stage identify that state; changing any of them can strand resources.

There is one [stack](../alchemy.run.ts) and one workspace lockfile. Alchemy beta.87 uses the workspace Effect 4.2.2. Keep `unenv` aligned with the Cloudflare preset. Check the stack import, not just `--help`, after upgrades. The Worker accepts prebuilt assets; a second `Website.Astro` or `StaticSite` build would execute project code with deployment credentials.

## Before enabling delivery

1. Keep `master` as the protected default branch. Review workflow, lockfile, asset preparation and `alchemy.run.ts` changes as privileged code. Configure GitHub environments `preview`, `main` and `prod`, each limited to `master`. Require independent approval for `prod` and prevent self-approval. Do not enable promotion without these controls.
2. Review the [public launch gates](../docs/community-preview.md), including emitted asset notices and availability of the exact public npm versions referenced by the registry. Every workers.dev site is public; `noindex` is not access control. Keep the switch off while the registry points to unpublished packages.
3. Approve the Cloudflare accounts, workers.dev subdomains, costs, state bootstrap and least-privilege API tokens separately. Keep production separate. Use the same non-production Cloudflare account and workers.dev subdomain for `main` and `preview`: previews require the parent Worker. For each environment set variables `CLOUDFLARE_ACCOUNT_ID` and `WORKERS_SUBDOMAIN` (one label, not a URL) and **environment secret** `CLOUDFLARE_API_TOKEN`. Never put deployment credentials in repository-wide secrets or PR builds. Verify Alchemy's [Cloudflare state setup](https://alchemy.run/) for each account before unattended use.
4. Configure [release channels](release-channels.md) separately. Only then set `ALCHEMY_ENABLED` to `true` and run a verified integration delivery to create the parent Worker. Validate one disposable preview and its deletion before relying on automation.

## Routes and rollback

- A successful same-repository PR targeting `master` creates a [native preview](https://alchemy.run/cloudflare/compute/previews) of `main` at `https://pr-<number>-effect-auth-ui-main.<subdomain>.workers.dev`. A later successful commit updates it. Closing or merging, even after a base-branch change, destroys only its `pr-<number>` stage, using trusted `master` code and remote state, not the PR checkout. Forks receive checks only. Stale heads, ambiguous PR associations and reopened PR cleanup are skipped.
- A successful `unstable` release of the current `master` push, including a validated [site-only build](release-channels.md#when-does-master-publish) that reuses published npm pins, updates `effect-auth-ui-main` in stage `main`. Alchemy retains permanent Workers on removal; this preserves the resource, not its state tracking. Both non-production stages set `X-Robots-Tag: noindex`. There is no SPA fallback for missing registry items.
- For `prod`, manually run **Release** on `master` with the prepared beta version and its exact successful push CI run ID. Check the tag, SHA and GitHub pre-release before approving `prod`. The single production Worker serves the latest site at `/` and [archived versions](versioned-docs.md) under `/v/<version>/`.

Alchemy only consumes the selected run's prebuilt files outside its trusted checkout.
The full tree, including historical registries, shares one 20,000-file budget.
Deployment never builds tagged code or runs programs from an artifact. Revert
integration with a new reviewed merge. For a production correction, prepare a
new beta rather than moving existing tags. Rerun a failed deployment only if
its artifact is still available. Integration must match current master; production
must match its approved release SHA and the complete published catalog. For PR
cleanup, confirm the PR is still closed and rerun the **Alchemy** run triggered
by **Preview closed**. Never rerun a deployment to request cleanup.

## PR preview lifecycle

For internal PRs against `master`, CI supplies static files only. Alchemy runs
from `master`, checks the current PR head, and uses the `preview` environment.
**Preview ready** means the public homepage and registry both returned HTTP 200
without redirects and the served registry matched the prepared copy byte for byte.
The GitHub Actions comment lists the verified item count and links to the docs,
registry, CI attempt and deployment. Check the stage and linked commit before
using the expandable shadcn command in a disposable project.

A separate job with PR write permission, no checkout and no Cloudflare credentials
rechecks the PR before updating the same bot comment. If delivery fails after the
trusted preview recheck, the comment reports failure without preview links or
install instructions. Earlier failures, cancelled runs and stale heads leave the
comment unchanged. Only successful cleanup marks a preview as removed.

On close or merge, `preview-closed.yml` runs without permissions or checkout.
Its run name is a hint, not authorization. Alchemy validates the workflow,
repository, PR number, head SHA and closed state before destroying `pr-N`.
It marks an existing comment as removed without posting a new one. Preview
runs queue together so a close cannot race an in-flight update. Production
and integration use a separate queue. No `pull_request_target` exception is
needed. If the close signal is missing (for example, a PR with merge conflicts),
check for a remaining preview before assuming cleanup succeeded.
Disabling delivery does not cancel active operations or remove Workers.

## Example policy (offline only)

`infra/demo/config.ts` describes both examples. It creates **no resources**.
The Docs stack does not read `EAU_DEMO_POLICY`. No setting enables a deployment,
changes billing, sends mail or affects local example apps. Run the offline checks:

```sh
pnpm exec tsc -p tsconfig.alchemy.json
node --test scripts/alchemy.test.mjs
```

`demoPlan` reads optional JSON via Effect Config. Omit `domain` for workers.dev;
`{"domain":"example.test","dailyRegistrations":25}` targets `effectcn.example.test`
and `uicontext.example.test` with workers.dev disabled. Only `main` and `pr-N`
are valid. Native previews use their parent Worker, not its public hostname.
Protect each parent's preview destinations with Access before creating any PR preview.

Limits are positive integers. Defaults are ceilings, not a price guarantee:
`registrationsPerHour` 3 and `loginsPerMinute` 5 per IP key;
`dailyRegistrations` 100 and `dailyAttempts` 300 (registration and login combined)
per example and stage. `maxAccounts` 500 caps registration **reservations** until
full dataset reset, not successful accounts. Even failed authentication costs a
slot once admitted. Windows start on UTC boundaries, not rolling intervals.
The offline runtime schedules a complete dataset reset `retentionDays` (default 7)
after first use, not after each registration. An expired object also clears on the
next API request. This includes sessions, organizations, signing material and counters.
No hosted cleanup job is running.

Before enabling hosting, verify the account is Free and measure CPU and storage.
Workers quotas are shared across the account; rejected traffic can exhaust them.
Use a trusted gateway for the canonical hostname, bounded body, pseudonymous IP
key, edge limit, Access identity and Turnstile Siteverify. Never accept these
facts from the client. Require a matching challenge for both actions. Reserve
through one SQLite Durable Object per example and stage using server Unix seconds
before password hashing. Admission never replaces CSRF, authentication or authorization.
None of those hosted integrations are active yet.

### Worker rehearsal, not deployment

Each entry in `infra/workers/` imports only its own application's portable backend.
Use `pnpm test:workers` after [preparing the examples](../apps/EXAMPLES.md).
The test uses local SQLite storage, a simulated edge limiter and an offline
Siteverify service. It cannot verify hosted CPU, billing, Access or Turnstile.

For a future Alchemy binding, pass the same `STAGE`, canonical `HOST` and optional
`EAU_DEMO_POLICY` to the Worker and its own SQLite `Sandbox` namespace (`DB`).
Use a distinct namespace per application and stage. Bind `THROTTLE`, a stable
private `IP_SALT` (at least 32 random bytes), public `SITE_KEY` and server-only
`TURNSTILE_SECRET`. Never use deployment credentials as runtime material.
Only accept `CF-Connecting-IP` from trusted Cloudflare ingress. The Worker blocks
all PR requests, including assets, until trusted Access validation exists.

Prepare `ASSETS` from the matching Vite `dist/` plus `infra/workers/demo-challenge.js`
at its root. Use Worker-first routing on **all** paths, no HTML redirects or SPA
fallback, and no alternate public asset origin. The document opts into browser
localization. The hosted form sends a short-lived, same-site challenge cookie;
the gateway removes it before forwarding and verifies the hostname and action.
The challenge is not a session. No real mail, test inbox or admin bootstrap is provided.

Keep activation blocked pending Free-plan measurements, abuse limits for other
writes, trusted preview isolation, reproducible unprivileged builds, and permission
to redistribute generated provider assets (particularly effectcn). The Nx plan
reports changes only; it neither deploys nor records successful baselines.
