---
"@effect-auth-ui/core": prerelease
---

Update the workspace and registry installation examples to Effect 4.2.2. The npm packages still accept Effect ^4.2.1.

**Registry migration:** For existing account, admin and organization installations, update the shared `effect` dependency and any matching `@effect/*` runtime packages to 4.2.2. Keep your edited client (`src/ui/auth/`) and server (`src/auth/`) files. No source or database migration is required. To roll back, restore the previous manifest and lockfile and reinstall.
