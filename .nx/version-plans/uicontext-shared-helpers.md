---
"@effect-auth-ui/account": prerelease
---

Refresh the shared UiContext helpers in the Stack Effect account catalog. The update adds room for focus rings and a Unicode-aware name initial.

**Registry migration:** No reinstall is required. If you update, review `Sx.ts` and `domain/Format.ts` together under `src/ui/uicontext/components/` and preserve local edits. Restore both previous files to roll back. No server or dependency changes are required.
