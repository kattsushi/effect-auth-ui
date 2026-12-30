## 0.1.0-beta.2

### 🩹 Fixes

- Refresh the UiContext sources in the Stack Effect account catalog. Button now exports `emphasisOf`, and the English count catalog drops `count.openRole.one` and `count.openRole.other`.

  **Registry migration:** Existing apps need no reinstall. Before updating Button, Input or Inline Notice, check your `src/ui/uicontext/` customizations for those keys. Keep any messages you use in your own translations. No server or dependency changes are required. Restore your previous UI files to roll back.

- Refresh the shared UiContext helpers in the Stack Effect account catalog. The update adds room for focus rings and a Unicode-aware name initial.

  **Registry migration:** No reinstall is required. If you update, review `Sx.ts` and `domain/Format.ts` together under `src/ui/uicontext/components/` and preserve local edits. Restore both previous files to roll back. No server or dependency changes are required.

- Refresh the UiContext Button in the Stack Effect account catalog. Normal and busy labels now share a truncation style that leaves room for letters like `g` and `y`.

  **Registry migration:** No reinstall is required. If you update, review `Button.ts` and `Truncated.ts` together under `src/ui/uicontext/components/` and preserve local edits. Restore both previous files to roll back. No server or dependency changes are required.

- Update the workspace and registry installation examples to Effect 4.2.2. The npm packages still accept Effect ^4.2.1.

  **Registry migration:** For existing account, admin and organization installations, update the shared `effect` dependency and any matching `@effect/*` runtime packages to 4.2.2. Keep your edited client (`src/ui/auth/`) and server (`src/auth/`) files. No source or database migration is required. To roll back, restore the previous manifest and lockfile and reinstall.

## 0.1.0-beta.1

### 🚀 Features

- Install Account first, then add Admin or Organizations. The four npm packages expose provider-neutral Effect contracts. The editable shadcn files connect Yielded Auth and Qadi in the application.

  **Registry migration:** For a new app, start with `account-panel` for your provider and `account-server`. If you tried an earlier checkout, move provider HTTP and mail imports to `src/auth/` and the shared account profile to `src/ui/auth/account/profile.ts`. Review `shadcn add --dry-run` before adding a feature, decline overwrites and merge local changes manually. Keep a Git checkpoint for rollback.
