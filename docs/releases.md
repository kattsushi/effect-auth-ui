# Prepare a release without publishing

Use `pnpm release:preview` to inspect the candidate. It leaves the checkout, tags, npm and infrastructure unchanged. Use a full Git checkout with dependencies installed. The release group is fixed: Core, Account, Admin and Organizations move together. Examples, editable registry files and docs are not npm packages.

## Describe a change

For a consumer-facing change, add a uniquely named Markdown file under `.nx/version-plans/`. Use the affected package as the key; one entry bumps the whole group. For a registry-only change choose the owning feature. For example:

```md
---
"@effect-auth-ui/account": prerelease
---

Account now supports a custom profile.

**Registry migration:** Compare `account-panel` with `shadcn add --dry-run`. Merge changes in `src/ui/auth/account/profile.ts` and keep the same profile on the server. Restore your Git checkpoint to roll back.
```

Use `**Registry migration:** None.` when no editable files change. Otherwise name the affected items, client and server paths, dependencies, upgrade steps and rollback. Keep the text public and user-facing. Nx uses the plans for release notes, not internal commit messages.

`initial.md` describes the already-versioned `0.1.0-beta.1` candidate. Its first preparation generates notes without incrementing it. After that, use `prerelease` for the next beta. Review the computed version before preparing: a normal `patch`, `minor` or `major` plan can end the prerelease series. Until 1.0, use a new minor and explicit migration notes for breaking changes.

## Rehearse in a clean, disposable checkout

Start from the reviewed commit with the plans committed. Do not use an existing dirty checkout.

```sh
git switch -c release/candidate
pnpm release:preview
pnpm release:prepare
git status --short
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm check
node --test scripts/release*.test.mjs scripts/registry.test.mjs
```

`release:prepare` writes files and consumes the pending plans. Review all four manifests, exact Core peers, lockfile, registry pins and install examples. `CHANGELOG.md` contains the history, `/releases/` renders it, and `docs/release-notes.md` is the latest GitHub Release body. Do not edit generated copies separately. If preparation fails, discard the disposable checkout and correct the source plans before starting again.

These commands leave `private: true` in place. They never publish, create a tag or push. Do not run bare `nx release` instead: that would bypass the registry synchronization and first-beta handling. Any future promotion must verify package availability and permissions, use `beta` rather than `latest` for prereleases, and publish Core and Account before their consumers. See the [launch checklist](community-preview.md).
