---
"@effect-auth-ui/core": minor
---

Install Account first, then add Admin or Organizations. The four npm packages expose provider-neutral Effect contracts. The editable shadcn files connect Yielded Auth and Qadi in the application.

**Registry migration:** For a new app, start with `account-panel` for your provider and `account-server`. If you tried an earlier checkout, move provider HTTP and mail imports to `src/auth/` and the shared account profile to `src/ui/auth/account/profile.ts`. Review `shadcn add --dry-run` before adding a feature, decline overwrites and merge local changes manually. Keep a Git checkpoint for rollback.
