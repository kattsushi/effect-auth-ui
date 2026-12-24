---
"@effect-auth-ui/account": prerelease
---

Refresh the UiContext sources in the Stack Effect account catalog. Button now exports `emphasisOf`, and the English count catalog drops `count.openRole.one` and `count.openRole.other`.

**Registry migration:** Existing apps need no reinstall. Before updating Button, Input or Inline Notice, check your `src/ui/uicontext/` customizations for those keys. Keep any messages you use in your own translations. No server or dependency changes are required. Restore your previous UI files to roll back.
