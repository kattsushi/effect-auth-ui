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

Trusted delivery must independently verify PR identity, revision, selection and producing
attempt, validate the downloaded files, and supply its own challenge script and protected
runtime. Neither a PR-provided hash nor a successful CI run authorizes deployment.
