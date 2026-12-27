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

Alchemy’s independent `uicontext` job **stages files only**. It checks the open PR and
current CI run, then follows the latest workspace attempt, even on a verify-only rerun.
A skipped upload leaves nothing to stage. A successful upload requires one unexpired
artifact with a SHA-256 digest. The pinned downloader verifies it by ID. Trusted `master`
code checks the layout and HTML references, then copies browser files and its own
`demo-challenge.js` into a fresh runner directory. Docs and Release do not depend on it.

The browser code remains untrusted. Before publication, independently confirm selection,
recheck the PR and bind the protected runtime. No Worker, preview link or cleanup is created here.

## Native deployment adapter (not wired to CI)

`deployPublicUiContext` in [public-deployment.mjs](example-previews/public-deployment.mjs)
returns an Effect yielding `{ deploymentId }`. Run only from the protected checkout with
Node services, an HTTP client and Distilled credentials supplied by the caller.

- Before calling, serialize changes, reserve capacity and recheck ownership of `accountId`,
  immutable `previewId`, `stage`, `label` and `host` under `effect-auth-ui-uicontext-main`.
  Before any upload the adapter reads the preview under that parent and checks the
  canonical ID, name, slug and Worker name. A name alias or missing identity stops delivery.
  Set `previousDeploymentId` to `null` only for a verified empty preview. For updates,
  supply the last verified deployment ID; the adapter preserves the `alchemy:v1` migration.
- Supply the absolute staged `directory`, a dedicated numeric `throttleNamespaceId`,
  `siteKey`, and Effect Redacted strings `turnstileSecret` and `ipSalt` (at least 32 characters
  for the salt). Only assets come from staging. The Worker entry is fixed in protected code.
- Verify the resulting deployment and isolated Sandbox namespace before publishing a link.
  On failure, reconcile first: a rejected response does not prove that nothing changed.

`node --test scripts/example-public-deployment.test.mjs` exercises SDK serialization
with an inert transport, not Cloudflare acceptance or ownership verification.
