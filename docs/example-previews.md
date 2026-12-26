# Private example previews are disabled

There are **no live example links**. This proposal prepares selection, a private
request gate and cleanup inventory for both variants in the existing non-production
account. It neither provisions resources nor changes documentation delivery.

After a frozen install, run the same offline checks as the CI workspace job:

```sh
node --test scripts/{demo-gateway,demo-challenge}.test.mjs infra/private-uicontext/*.test.mjs
node --test scripts/{example-previews,example-lifecycle,example-evidence}.test.mjs
```

Both variants use the real demo runtime, gateway
and admission policy with simulated native identity, assets, edge, Siteverify
and database bindings. This does not test hosted Access or the SQL backend.

## Request boundary

The [gate](../infra/example-previews/index.mjs) checks the expected host, PR
and audience, then uses the native Access identity and header filter. Only the
freshly sanitized request carries authority, via a private WeakMap entry scoped
to the adapter call. Runtime and gateway independently match its host, variant
and stage against `demoPlan`. Cloning or replaying it loses authority. Never
pass browser data as execution context or translate a PR stage to `main`.

## Integration contract

1. **Identify the PR from trusted events.** Require successful same-repository
   checks on the current head targeting `master`. Serialize by PR and recheck
   before writes. From protected code call `previewTargets("pr-12", label)` with
   the operator's existing workers.dev account label. The returned `host` is an
   expectation, never proof of a deployment.
2. **Select in isolation.** Run both [Nx targets](../apps/EXAMPLES.md#select-changed-examples-without-deploying)
   without credentials. Supply previous successful hashes scoped by account,
   stage and app. Pass their two parsed JSON records to `selectChanges(targets,
   reports)`. Results are hints, not authority: bind artifacts to the exact run
   and head, check hashes against trusted baselines and separately invalidate on
   backend or policy changes. Never run PR scripts, install PR dependencies or
   import PR modules in a privileged job.
3. **Assemble from protected code.** Use only the matching `effectcn.mjs` or
   `uicontext.mjs` factory under `infra/example-previews/`. Each exports its own
   trusted `Sandbox` and `createPreview(label, assets)`. Supply a private,
   data-only browser file reader, not a PR-provided handler. Review browser code
   before serving it to authenticated visitors; it can act as the visitor. Reject
   unexpected paths, symlinks, oversized files and missing notices. Include the
   trusted challenge script. No public asset origin or alternate route.
4. **Verify before announcing.** Require provider ownership, matching revision
   and exact HTTPS host, unauthenticated denial on every route class, authenticated
   browser/API smoke checks and cross-PR isolation. Only then record a successful
   hash and hand the verified URL, example, PR and SHA to the comment publisher.
   Never link an inferred host or advance a failed/skipped baseline.
5. **Close independently of selection.** Recheck closed state under the PR lock.
   Enumerate both targets even after a partial run. Match persisted resource IDs
   to the account, app and stage; stop on ambiguity. Remove links, disable routes,
   destroy only the owned stage and SQLite namespace, verify absence, then clear
   its baseline and inventory. Retain failed cleanup records for retry. Keep
   Access protection until routes are gone. Never delete parents or shared policy.

## Activation blockers

- Bind `ACCESS_AUD` from trusted operator configuration. Exercise the native
  identity path and all [demo controls](deployment.md#worker-rehearsal-not-deployment)
  in a reviewed Worker rehearsal before enabling any delivery.
- Confirm the provider supports worker-first native Access on every preview path,
  including assets, **before** creating reachable routes. Require scoped Access
  applications and audience bindings, not global policy changes. Verify native
  host naming against `demoPlan(stage, example).worker.preview` and provider output.
- Prove independent SQLite namespace lifecycle per app/stage with identical policy,
  host and stage in Worker and object. `storageKey` scopes `getByName` inside that
  namespace; it cannot create or delete one. Alarm expiry is not teardown.
- Require operator review of account limits, Turnstile, rate limits, runtime secrets,
  redistribution rights, artifact provenance and a disposable cleanup rehearsal.
  Keep delivery off if any guarantee is unavailable.

## Offline creation and removal contract

`infra/example-previews/lifecycle.mjs` has no provider driver or workflow trigger.
It models first creation only. Existing names stop the operation; never adopt a
same-name Preview on retry. The trusted driver must check the actual parent ID,
the Access application and effective sign-in policy (no bypass), and the
[per-Worker preview destination](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
before creation. Never accept that proof from a PR. Pass only trusted Worker
code and worker-first assets; use a local SQLite class, not a shared namespace.

The driver must serialize operations per stage, recheck protection at creation,
and persist ownership before acknowledging creation. An ambiguous result needs
reconciliation from trusted provider state, not name-based deletion. A failed
batch attempts to remove only newly acknowledged Previews. Retry close with
the original durable receipts, deleting by immutable ID and checking both
Preview and namespace disappearance. Do not remove parents or shared policies.

No credentials, provider state, update path or links are configured here.
Keep delivery disabled until the real adapter proves these guarantees.

## UiContext only: prepare or recover offline

`prepareUiContext` in `infra/example-previews/uicontext-lifecycle.mjs` returns
ownership evidence, **not permission to publish**. Inject trusted adapters only.
Hold the PR lock throughout. Use the same protected review and archived reports
as close. Key the durable slot by repository and PR, never by head or run.

- **Confirmed:** validate the original receipt, including both IDs, and require
  `isCurrent`. A lost confirmation acknowledgement needs only this read path.
- **Pending, malformed or mismatched:** stop for operator reconciliation. Even
  if the name is absent, never replay creation, adopt, delete or clear on restart.
- **Empty (only `undefined`):** require `protection(identity)` to attest exactly
  `{ verified: true, exactEmails: true }` for this target: effective protection
  without bypass and only the protected explicit reviewer email list, independent
  of account membership. A configuration match alone is insufficient. Inject
  `api` reads to verify the parent, Access destination and missing preview name.

For an empty slot, `insertIfAbsent` must durably reserve the frozen
`{ operationId, identity }` before `createOnly`. Fence writes on current lock
ownership and intent. At creation recheck protection and enforce absence
atomically; never upsert. Accept only a definitive `{ operationId, receipt }`
from that operation, not a later lookup. Require `confirmIfCurrent` to atomically
replace that exact intent with the unchanged close receipt. Do not expire pending
records or infer failure from a timeout. No live adapter is implemented.

## UiContext only: retry a verified close offline

`closeUiContext` in `infra/example-previews/uicontext-lifecycle.mjs` starts with
an **already persisted receipt**. It cannot create or adopt a Preview. Run
`node --test scripts/example-uicontext-lifecycle.test.mjs` with synthetic adapters.

1. Under the closed PR's lock, load the original protected review and both archived
   plan reports, not the latest selection. Only a UiContext-only deployment qualifies.
   Match account, repository, PR, head SHA, reviewed artifact SHA-256, plan hash,
   target, parent Worker and Access configuration against the stored receipt.
2. Require `isCurrent` to match the entire frozen receipt, including both resource IDs.
   Inject inspector reads via `api`. For a present match, `isolated` must prove exclusive
   storage. `removeById` must condition deletion on that same current ownership and
   isolation at write time. Never target a name, parent, pilot or separate namespace.
3. Only `removed` permits `clearIfCurrent` to atomically clear that exact record.
   On timeout or incomplete evidence, retry with the retained receipt. Already absent
   resources still require both lookups and inventory, without a second delete.

These adapter guarantees are unproven. Keep delivery disabled pending durable creation
intent and crash recovery, provider verification, and effective Access enforcement of
an explicit reviewer email allowlist independent of account membership.

## Read-only Cloudflare evidence

`inspectPreview` uses the Cloudflare SDK version already locked for Alchemy.
It checks trusted parent and Access application IDs, audience and a single
`preview_worker` destination without public overrides. A present preview must
match its stage and parent, with exactly one SQLite `Sandbox` namespace.
The host is computed, not probed. Never use this result as a creation receipt,
proof of effective policy, permission to delete, or a link to advertise.

A missing name alone returns `not-found`. With a trusted prior receipt,
`removed` requires Cloudflare error 10025 for both name and immutable ID,
plus a complete inventory containing neither the namespace nor the preview ID.
Missing paging evidence fails closed. CI injects simulated read operations;
no account is queried and no access policy or resource is changed.

### Private PR email policy (offline proposal)

[inspectEmailPolicy](../infra/example-previews/email-policy.mjs) checks configuration,
not authorization. Supply the same trusted target as `inspectPreview` plus a
protected `policyId` and `emails` (1–100 distinct lowercase ASCII addresses).
Never derive either from PR content or account membership. Do not log inputs,
HTTP bodies or SDK diagnostics.

The pinned SDK reads the parent and application, then lists and fetches the
application policy. Only one attached Allow policy with that exact email set,
empty Require and Exclude arrays and complete single-page counts can match.
An ID-only attachment must resolve in both reads. The accepted wire shape is
deliberately narrow: even unfamiliar metadata can fail closed. CI uses only
synthetic HTTP responses. Success returns `{ status: "matched" }`; failures
report `Unverified email policy`.

Before any live use, review the actual response shape and policy configuration
under separate approval. Verify enforcement with an invited reviewer, an
unlisted account member and anonymous requests. A match does not establish
runtime protection, authorize deployment or remove the activation blockers.
