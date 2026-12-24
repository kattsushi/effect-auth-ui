# Private example previews are disabled

There are **no live example links**. This proposal prepares selection, a private
request gate and cleanup inventory for both variants in the existing non-production
account. It neither provisions resources nor changes documentation delivery.

Run `node --test scripts/example-previews.test.mjs scripts/demo-gateway.test.mjs`
offline after a frozen install. Both variants use the real demo runtime, gateway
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
