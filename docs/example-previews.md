# UiContext PR previews: public pages, protected app

**No live links or delivery yet.** New UiContext PR previews will open without
Cloudflare Access. App sessions, permissions, same-origin and CSRF checks,
Turnstile for registration and login, edge limits and SQLite quotas still apply.
This supersedes the private-only proposal below for new UiContext PRs only.
Do not publish effectcn pending license clearance or change existing private or
production entrypoints.

## Public runtime contract

- From protected code, bundle [public-uicontext.ts](../infra/workers/public-uicontext.ts)
  (default Worker and named `Sandbox`). Never select the mode from PR code,
  artifacts, policy or bindings. Use worker-first `ASSETS` with reviewed browser
  files and the trusted `demo-challenge.js`; no separate public asset route.
- Bind trusted `STAGE` and `HOST` in Worker and object from the UiContext target
  of `previewTargets(stage, accountLabel)`. Verify the provider matches exactly:
  `https://pr-43-effect-auth-ui-uicontext-main.<accountLabel>.workers.dev` for
  `pr-43`. No deployment URL, custom domain, alternate route or `main` fallback.
- Provide `SITE_KEY`, `TURNSTILE_SECRET`, `IP_SALT` (at least 32 characters),
  `THROTTLE` and optionally `EAU_DEMO_POLICY`. Bind `DB` to a separate SQLite
  `Sandbox` namespace per PR. The object key `example-uicontext-pr-43` is not
  namespace isolation. Verify ownership and teardown independently of expiry.
- Delivery must enforce capacity for five simultaneous PRs, verify the current
  revision and exact host before publishing, and remove owned resources on close.
  The runtime does not provision or verify provider resources.

After preparing the demo build, run `PATH="$PWD/node_modules/.bin:$PATH" node --test scripts/demo-worker/test.mjs`
for local workerd and SQLite coverage. Siteverify, assets and edge limits are
simulated; this is not a live Turnstile or Cloudflare check.

## Historical private proposal (all sections below)

The following Access requirements and rehearsal apply only to private previews.
They are not the public delivery path.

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

## UiContext: proposed Cloudflare rehearsal (offline only)

**Hold.** Review this plan and the offline checks first. Nothing here authorizes
live calls, provisioning, deployment or publication. Obtain explicit operator
approval for each operation (including reads and cleanup) before acting. Record
scope, stop conditions and who may clean up before starting. Keep delivery off.

### Before either create request

- Use a dedicated, disposable, empty parent Worker in the same existing free
  account. Verify account and immutable parent ID, no shared resources or
  inherited bindings, and exclusive operator control. Fence out all other writers
  through cleanup. Never use the pilot or a PR target.
- Check current limits, account usage and complete paginated parent inventory.
  Reserve room for **both** attempts to succeed without automatic eviction.
  Stop if capacity, isolation or inventory completeness is uncertain.
- Require a preconfigured Access application with the expected audience and a
  single `preview_worker` destination for this parent. Verify one exact-email
  allowlist independent of account membership, no bypass or public overrides.
  Require independent, provider-confirmed evidence of effective protection on
  preview and deployment hosts. Neither configuration nor the later canary
  qualifies. Never expose a route to establish trust.
- Require evidence that the provider supports deletion by immutable ID conditional
  at write time on unchanged ownership and isolation. **Hold before creation**
  if this or any other guarantee is unknown.
- SDK rc.20 uses `name`; the [official create schema](https://developers.cloudflare.com/api/workers/previews/methods/create/)
  also requires `logpush`, `observability`, `tags` and `tail_consumers`.
  `PreviewAlreadyExists` is only the pinned SDK's duplicate-name expectation.
  Require provider confirmation of the metadata-only request and typed conflict.
  Never guess fields, try alternate payloads or deploy.

### One metadata-only race, not a deployment

1. Require typed `PreviewNotFound` (10025) for a fresh, unique rehearsal name
   and absence in complete inventory. Persist two durable records **before launch**:
   distinct correlation IDs, same account, parent ID, name and request digest.
   Disable retries at every layer. Recheck protection, exclusion and absence.
2. Release exactly two concurrent create POSTs together for that name, once.
   Send no code, assets or bindings. Bind each response to its attempt and
   durably record timing, provider request ID, typed outcome and returned ID.
3. Require exactly one definitive creation with an immutable ID and one explicit
   provider-typed duplicate-name conflict. **HTTP 409 alone is insufficient.**
   Read the winner independently by ID and name. Both must match the successful
   response, parent and name. Compare all inventory pages to the baseline:
   exactly that addition, no replacements, evictions, deployments or namespaces.

A passing pair is one observation, **not proof of atomicity** or permission to
activate. On timeout, lost response, unexpected status, mismatched reads, missing
proof or any other ambiguity, stop and quarantine the records and target under
Access for operator reconciliation. Never replay, adopt a lookup result or
attempt speculative deletion.

### Cleanup and evidence

Only the authorized operator may delete the confirmed winner, by immutable ID
only, conditional at write time on unchanged ownership and isolation. Require
`PreviewNotFound` (10025) by both name and ID and complete inventory restored
to baseline. Retain records on failure; keep Access in place. Never delete
the parent or policy. Metadata alone has no
SQLite receipt: do not fabricate one or invoke `closeUiContext`. A real close
still needs its original receipt and verified Preview and namespace absence.

**Redacted evidence template** (use aliases; keep original records protected):

- Approval references / operator / scope / time window / cleanup authority:
- Parent alias / writer lock / capacity / schema and enforcement evidence:
- Attempt A and B separately: correlation alias / digest / start–end / request
  alias / status and typed code / returned ID alias:
- ID and name reads / inventory pages and delta / conditional cleanup / absence:
- Decision (observed or quarantined) / unresolved issues / responsible operator:

### Separate future inert canary

Only with fresh approval, the same protection gates already satisfied and a
separate cleanup plan, use an inert fixture with no PR content or real data.
On **both preview and deployment URLs**, test assets and API in isolated
sessions. Anonymous users and an unlisted account member must receive no
fixture content; a listed nonmember must authenticate and receive the expected
fixture on every path. Record only redacted outcomes by host class, path and
identity class. Stop on any leak, unexpected denial or inconclusive result;
contain under the approved plan and verify cleanup. Never publish a test URL.

References: [Workers Previews](https://developers.cloudflare.com/workers/previews/)
· [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).
