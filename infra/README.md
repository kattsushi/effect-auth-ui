# UiContext PR browser assets

CI prepares an **untrusted static artifact**, not a deployment. With `ALCHEMY_ENABLED=true`,
the workspace job compares `example-uicontext:deployment-plan` hashes for the PR merge
base and checked-out merge commit on same-repository PRs. Equal hashes skip the build.
Build or upload failures appear in the workspace summary without blocking Docs.

`uicontext-static-<workspace run_attempt>` lasts 14 days. It contains only `index.html`,
`assets/` (hashed index and Spanish client JS/CSS), `LICENSE` and `THIRD_PARTY_NOTICES.txt`.
A verify-only rerun does not create another copy. No server, Worker, challenge script,
credentials or deployment baseline belongs in this artifact.

The producer uses the workspace registry and frozen [account sources](../scripts/account-sources.mjs).
Review the eight extra [SHA-256 pins](../scripts/uicontext-artifact.mjs) against the parsed
`https://uicontext.com/r/<name>.json` documents before enabling delivery. Only missing
component sources are copied. Drift fails the build; never refresh pins automatically.

Alchemy’s independent `uicontext` job **stages files only by default**. It checks the open PR and
current CI run, then follows the latest workspace attempt, even on a verify-only rerun.
A skipped upload leaves nothing to stage. A successful upload requires one unexpired
artifact with a SHA-256 digest. The pinned downloader verifies it by ID. Trusted `master`
code checks the layout and HTML references, then copies browser files and its own
`demo-challenge.js` into a fresh runner directory. Docs and Release do not depend on it.

## Public previews (disabled by default)

Leave repository variable `UICONTEXT_ENABLED` unset pending operator review. Enabling it
alongside `ALCHEMY_ENABLED` allows **both deployment and cleanup**. Keep both enabled
until all owned previews have been removed. Before opting in:

- Protect the `preview` environment and restrict it to trusted `master`. Verify the existing
  Cloudflare state store is current and the parent Worker is ready. No bootstrap or upgrade
  is authorized. Confirm `CLOUDFLARE_ACCOUNT_ID`, `WORKERS_SUBDOMAIN`, the immutable
  `UICONTEXT_WORKER_ID`, dedicated numeric `UICONTEXT_THROTTLE_ID` and a Turnstile
  `UICONTEXT_SITE_KEY` valid for the preview hosts.
- Provide environment secrets `CLOUDFLARE_API_TOKEN`, `UICONTEXT_TURNSTILE_SECRET`
  and `UICONTEXT_IP_SALT`. Only the reconciliation step receives them in this job.
- Treat all browser code as untrusted. Anyone can open the example without Access.
  Use test data only. App authentication, permissions, Turnstile, quotas and isolated
  SQLite remain in force. This does not enable effectcn.

[Delivery](../scripts/deliver-uicontext.mjs) compares Git objects without checking out PR
code. Only protected sources build the backend. The workflow summary links a verified
ready receipt after a fresh PR check, not a browser smoke test. The close relay needs
neither a build nor an artifact. A stale head, reopened PR or mismatched repository
cannot authorize cleanup. Docs and their PR comment remain independent.

## Release the empty reservation for #53 only

After an operator has verified and manually removed the empty preview, dispatch
[Release empty UiContext reservation](../.github/workflows/release-empty-preview.yml)
once on protected `master`. Enter `53`, the full current PR head SHA and the immutable
preview ID recorded **before** removal. The reviewed SHA-256 of `head:previewId`
pins that exact pair. A later commit or another ID cannot authorize release.

The protected `preview` job shares Alchemy’s queue. It checks the open PR and ledger,
verifies the parent, absence by name and ID and the full namespace inventory twice,
then removes only the matching empty pending row and verifies the remaining ledger.
It permits one ledger PUT and cannot create, deploy or delete a preview.
On failure **do not retry**: inspect
ownership first, since a write may have succeeded even if readback failed.

## Confirm the interrupted deployment for #53 only

For the existing **deployed** preview, do not release or redeploy. After review, dispatch
[Confirm UiContext preview for PR 53](../.github/workflows/confirm-uicontext-preview.yml)
once on protected `master` with no inputs. It shares the `preview` environment and Alchemy
queue. Only the pinned open draft in `kattsushi/effect-auth-ui` targeting `master` qualifies.
The job checks the exact `deploying` reservation against the live public preview, Worker,
deployment and SQLite Sandbox. The reviewed SHA-256 covers the JSON array of repository,
PR number, head, host, Worker ID, preview ID, deployment ID and namespace ID, in order.
It rechecks the PR and unchanged ledger, writes only that row to `ready` in place with
one ledger PUT and verifies the entire readback. No preview mutations. On failure **do
not retry**; inspect ownership first.

## Native deployment adapter

`deployPublicUiContext` in [public-deployment.mjs](example-previews/public-deployment.mjs)
returns an Effect yielding `{ deploymentId }`. Run only from the protected checkout with
Node services, an HTTP client and Distilled credentials supplied by the caller.

- Before calling, serialize changes, reserve capacity and recheck ownership of `accountId`,
  immutable `previewId`, `stage`, `label` and `host` under `effect-auth-ui-uicontext-main`.
  Before upload, the adapter verifies the canonical ID, name, slug and parent. If Cloudflare
  omits `worker_name`, the public preview must return exactly one URL: `https://<host>`.
  A conflicting Worker name or URL stops delivery. A matching URL never proves ownership.
  Set `previousDeploymentId` to `null` only for a verified empty preview. For updates,
  supply the last verified deployment ID; the adapter preserves the `alchemy:v1` migration.
  Deployment responses may omit preview ID or name only when `latest` and by-ID reads
  under the immutable preview both confirm the deployment ID and `alchemy:v1`. Conflicting
  echoes stop delivery or cleanup. A POST alone never confirms delivery.
- Supply the absolute staged `directory`, a dedicated numeric `throttleNamespaceId`,
  `siteKey`, and Effect Redacted strings `turnstileSecret` and `ipSalt` (at least 32 characters
  for the salt). Only assets come from staging. The Worker entry is fixed in protected code.
- Verify the resulting deployment and isolated Sandbox namespace before publishing a link.
  On failure, reconcile first: a rejected response does not prove that nothing changed.

`node --test scripts/example-public-deployment.test.mjs` exercises SDK serialization
with an inert transport, not Cloudflare acceptance or ownership verification.

## Public ownership lifecycle

Run `reconcilePublicUiContext(input, { store, isCurrent })` from
[public-lifecycle.mjs](example-previews/public-lifecycle.mjs) under **one exclusive workflow
across all PRs**, including cleanup. Hold it until the Effect finishes. The configured
Alchemy store must reserve `EffectAuthUiUiContextOwnership/previews` for this ledger;
`getOutput` and `setOutput` do not provide compare-and-swap.

- Supply trusted `accountId`, immutable parent `workerId`, `label`, `repository`, numeric
  `pr`, full `head` SHA and `action`. `isCurrent({ repository, pr, head, action })` must
  return an Effect that freshly verifies the same-repository PR, head and open/closed state.
- For `deploy`, select UiContext independently and supply the staged directory and runtime
  bindings above. Only a `ready` receipt confirms delivery. Five distinct PRs fit, counting
  pending operations; updates keep the existing Preview and SQLite namespace.
- For `close`, no artifact is needed. Only verified removal frees capacity. `unowned`
  does nothing. Reconcile uncertain `creating` or `deploying` records manually; a repeated
  `close` on `removing` can verify disappearance but never repeats the delete.

`node --test scripts/example-public-lifecycle.test.mjs` uses inert HTTP and in-memory state.
