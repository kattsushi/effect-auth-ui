---
"@effect-auth-ui/account": prerelease
---

Refresh the UiContext Button in the Stack Effect account catalog. Normal and busy labels now share a truncation style that leaves room for letters like `g` and `y`.

**Registry migration:** No reinstall is required. If you update, review `Button.ts` and `Truncated.ts` together under `src/ui/uicontext/components/` and preserve local edits. Restore both previous files to roll back. No server or dependency changes are required.
