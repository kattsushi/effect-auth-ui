# Private example previews are disabled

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
