# Run the account examples from source

Each example owns its authentication server. Use `start` for local HTTPS or [serve a prebuilt demo](#serve-a-prebuilt-demo) behind a trusted TLS proxy. Neither requires `apps/playground`. These demos are for fictional accounts, not production authentication.

These two private apps started from Stack Effect 0.28.0 with the official and
Labs catalogs, `--monorepo nx` and two `client-effect-ui` targets. UiContext
uses StyleX. The effectcn app keeps Tailwind. Each app owns the files installed
by shadcn; the external controls are not checked into this repository.

## Install the views and server bindings

From the repository root, install the workspace and serve a fresh registry:

```sh
pnpm install --frozen-lockfile
pnpm build:demo
out=$(mktemp -d)
pnpm registry:build "$out"
python3 -m http.server 4350 --bind 127.0.0.1 --directory "$out"
```

In a second terminal at the repository root, run the following on a clean
checkout. The shadcn CLI fetches upstream controls over the network. Do not
overwrite an existing Tailwind stylesheet or local component edits.

```sh
mkdir -p apps/example-effectcn/src/styles
css=apps/example-effectcn/src/styles/tailwind.css
test -e "$css" || printf '@import "tailwindcss";\n' > "$css"

# Only in this checkout: resolve unpublished packages from the workspace.
for variant in uicontext effectcn; do
  pnpm_config_link_workspace_packages=true pnpm_config_prefer_workspace_packages=true \
  packages/distribution/node_modules/.bin/shadcn add -c "apps/example-$variant" \
    "@effect-auth-ui/$variant/account-full" \
    "@effect-auth-ui/$variant/organizations-full" "@effect-auth-ui/$variant/admin-full" \
    "@effect-auth-ui/$variant/user-avatar" "@effect-auth-ui/$variant/user-button" \
    "@effect-auth-ui/$variant/settings" "@effect-auth-ui/$variant/organization-switcher" \
    "@effect-auth-ui/$variant/theme-switcher" "@effect-auth-ui/$variant/theme" "@effect-auth-ui/$variant/organization-tabs" \
    @effect-auth-ui/organization-membership-client \
    @effect-auth-ui/localization @effect-auth-ui/account-es \
    @effect-auth-ui/admin-es @effect-auth-ui/organizations-es
done
```

These examples mount all three features. In your own project, [add only the next module](../registry/greenfield.md#4-grow-the-installation). The workspace flags are not needed with published packages or the tarball preview.

Stop the registry server. For upgrades, add only the missing items above.
Review differences in shared files instead of overwriting local edits.
If you customized standalone `sign-in.ts`, `sign-up.ts` or `session.ts` wrappers,
import those exports in `account/account.ts` instead of the default `index.ts` views.

Run `pnpm exec nx run-many -t typecheck --projects=example-uicontext,example-effectcn`.
If UiContext reports TS6133 for `localeSource` and `AvatarPresence`, use the [two import-only corrections](../registry/README.md#strict-uicontext-installs). Alternatively, generate the fixes in a temporary directory with the workspace linter:

```sh
controls=apps/example-uicontext/src/ui/uicontext/components
review=$(mktemp -d)
cp "$controls/Avatar.ts" "$controls/Toast.ts" "$review/"
printf '%s\n' '{"rules":{"no-unused-vars":["error",{"argsIgnorePattern":"^_"}]}}' > "$review/oxlint.json"
pnpm exec oxlint -c "$review/oxlint.json" --fix-suggestions "$review/Avatar.ts" "$review/Toast.ts"
for file in Avatar.ts Toast.ts; do
  diff -u "$controls/$file" "$review/$file" || test "$?" = 1
done
```

If the diff removes only those two unused imports, run `cp "$review/Avatar.ts" "$review/Toast.ts" "$controls/"` and rerun typecheck. Keep strict compiler settings and the separate `AvatarPresence` export.

Nx hashes the ignored TypeScript and CSS files separately for each app.

## Appearance and organization sections

Open the account menu on the home page or in the header and choose **Layout → Centered** (default) or **Full**. Centered caps the page at 72rem; Full uses the available width with the same side padding. Sign-in and registration forms stay compact. The browser remembers the choice separately for each example origin, including after sign-in.

Choose System, Light or Dark from the Theme Switcher in the account menu or **Account → Appearance**. The choice is local to this browser and origin. System follows your OS. Installed documentation previews instead follow the documentation theme, even when navigating inside a preview.

Open `/` as a guest and choose **Sign in** or **Create account** from the full Account button. The forms also live at `/auth/sign-in` and `/auth/sign-up`. Registration requires a separate sign-in. By default sign-in opens `/settings/account`; a protected link returns you to the requested page instead. Select the brand to return home.

The home page and header both mount `user-button`: the home page uses `variant: "full"` and the bar uses the icon trigger. `theme` installs independently of Organizations. The examples apply the saved scheme before paint and call `initializeTheme()` once to follow later changes.

The selector shows the current workspace for a membership URL, and otherwise shows the selected session organization or the signed-in person. Explicitly choosing an identity confirms the session change before navigating to that identity’s settings. Opening a directory result does not select it.

Open **Settings → Organizations** for memberships, creation and incoming invitations. Manage opens `/organization/@slug/settings` or `/organization/<id>/settings` when there is no slug or the target comes from global search. It does not switch the signed-in account. **People** groups members, role assignment and sent invitations. **Roles** edits policies only when the server supplies a catalog. The profile is read-only. The example does not implement organization deletion or logo changes.

## Try real authentication

Run either command from the repository root. To use both examples at once, use separate terminals:

```sh
pnpm --filter @effect-auth-ui/example-uicontext start
pnpm --filter @effect-auth-ui/example-effectcn start
```

Open [UiContext](https://uicontext.localhost:4175/) or
[effectcn](https://effectcn.localhost:4176/) in a browser that resolves
`*.localhost` to loopback. The local HTTPS certificate is self-signed.
If the port is in use, set `EAU_PORT` to a free port from 1 to 65535. Keep the same hostname: cookies are not isolated by port.
Use fictional details and a unique test password of at least 15 characters.
Open `/auth/sign-up`, register, then sign in explicitly. Registration does not create a session.
Reload the signed-in home page to check session restoration. Open the avatar menu, choose **Settings**,
then try these links:

- `/settings/account` shows the current display name, email and avatar. It does not edit the profile.
- `/settings/security` shows the current session and lets you sign out.
- `/settings/organizations` opens the existing organization tools. Use the selector in the bar to switch your active membership or create an organization.
- `/admin/users` opens **Administration**. The server still requires an administrator grant.

Try a private URL in a fresh browser context. Guests return to that page after sign-in.
The older `/?organizations` and `/?admin` links still work.

When upgrading, merge the `initialScreen`, `onAuthenticated`, `onLogoutStart` and
`onRequestSettled` options in `account/client.ts` and the `onMemberships` callback in
`organization-client.ts` and `organization-state.ts`. The latter lets the selector use
the panel’s verified list without a second request. The effectcn
app imports Tailwind through `src/controls.css`: keep its `@source` directive so
Tailwind scans the installed controls even though Git ignores them.

Each `src/client.ts` mounts its own `src/ui/auth/account/` files.
Edit `account/account.ts` in one app and rebuild it to change its English sign-in
heading without changing the other app. The browser and server share the Yielded Auth
contract through `src/profile.ts`. Edit the installed bindings in each app:

| File                                   | What to change                                             |
| -------------------------------------- | ---------------------------------------------------------- |
| `src/ui/auth/account/profile.ts`       | Registration fields, session claims and actions            |
| `src/ui/auth/account/client.ts`        | Yielded client operations and UI requests                  |
| `src/auth/account/server.ts`           | Session and password strategies and email verification     |
| `src/auth/admin/privileges.ts`         | Global administrator permissions in Qadi                   |
| `src/auth/organizations/membership.ts` | Organization role resolution and permission checks in Qadi |

Keep `src/auth/` server-only. Each application supplies localized notices, navigation
and its chosen controls without a provider argument.

The generated Effect UI server entry prerenders only the loading state.
Each app owns its navigation, stylesheet files, demo notices and language selection.
The optional Spanish catalogs are installed into that app, not imported from a sibling.
Each app’s `src/launch.ts` serves the built pages and the same-origin API on loopback. `src/profile.ts` keeps the existing `playground` namespace for compatibility; it does not import that app. `src/backend/` combines Yielded sessions and persistence with the public Account, Admin and Organizations layers, including Qadi authorization, global search and the role editor. Separate hostnames isolate cookies; each app has its own `.data/accounts.sqlite`.

The two hosts intentionally own separate copies of the SQLite setup and local policy. When changing either, review both `src/backend/` directories and run both tests below. Review the installed bindings above when upgrading the public packages.
To verify the public installation without this workspace or its server,
[build a standalone consumer](../registry/greenfield.md).

After installing the views, check both launchers with Chromium. The test uses temporary databases and loopback ports 5575 and 5576, not your running previews. Set `CHROMIUM` to a local Chromium executable if you don’t have Playwright’s browser installed.

```sh
pnpm build:demo
pnpm --filter './apps/example-*' build
node --test scripts/standalone-examples.test.mjs
```

## Serve a prebuilt demo

Build once using the commands above. For each app, keep its trusted `dist/`, `package.json`, `src/serve.ts`, `src/backend/`, `src/auth/`, `src/profile.ts`, `src/ui/auth/{account/profile,localization}.ts` and the installed runtime dependency graph, including the built public packages and their Qadi peers. Keep workspace package links intact if using the source installation. Check the notices and component redistribution terms before sharing a build.

Run from the app directory with Node 24.11+ or 26+. Replace the example values; provide a separate writable private directory outside `dist/` for each app.

```sh
EAU_ORIGIN=https://accounts.example.invalid EAU_DATABASE=/private/demo/accounts.sqlite EAU_PORT=8080 node src/serve.ts
```

`pnpm serve` runs the same entry. It does not build, start Vite or load DevTools. `EAU_ORIGIN` must be the exact external HTTPS origin without a path or trailing slash. `EAU_DATABASE` is an absolute SQLite file path. The HTTP listener binds only to `127.0.0.1` (default port 8080). Use a trusted same-host proxy that terminates TLS, preserves the canonical `Host` and browser `Origin`, and **overwrites** `X-Forwarded-Proto` with `https`. Do not expose the loopback listener or cache authentication responses.

Restart after replacing the build: the server loads the page, hashed JS/CSS and notices at startup. Mail is disabled by default; an app embedding `serve` can supply its own `delivery` service. Run `node --test scripts/standalone-examples-serve.test.mjs` from the workspace root to check both builds with simulated proxy headers and temporary databases.

## Inspect the examples with Effect UI DevTools

Run either command from the repository root after installing the views and server bindings. When the optional Node peer is absent, `dev` prints a notice and starts the same HTTPS application without the inspector or MCP. Other startup errors still fail.

To enable inspection in a standalone consumer, install matching development dependencies in that consumer: `pnpm add -D @effect/ui-devtools@4.2.1 @effect/platform-node@4.2.1 redis@6.4.0`. The Redis client satisfies a Node platform peer with automatic peer installation disabled; you do not need a Redis server. Do not rely on the workspace distribution tool’s transitive 4.2.0 dependency.
Use separate terminals to inspect both apps at once.

```sh
pnpm --filter ./apps/example-uicontext dev
pnpm --filter ./apps/example-effectcn dev
```

| App       | Development page (local HTTPS)             | MCP endpoint (Streamable HTTP) |
| --------- | ------------------------------------------ | ------------------------------ |
| UiContext | `https://example-uicontext.localhost:5175` | `http://127.0.0.1:4774/mcp`    |
| effectcn  | `https://example-effectcn.localhost:5176`  | `http://127.0.0.1:4775/mcp`    |

Open the page and keep the tab open. The dev certificate is self-signed.
Use only fictional data on a trusted machine: local clients can read the log
without a token. Never forward the ports. Message dispatch is disabled.
This mode mounts the client directly with an in-memory API and no test inbox.
Stop with Ctrl+C to discard the data. Use `start` for the prerendered preview
without DevTools. To change only the inspector port, set `EAU_INSPECT_PORT` to a free local port.

After building the public packages, run `node --test scripts/standalone-examples-dev.test.mjs` with the inspector installed. In a minimal copy without its optional peer, prefix that command with `EXPECT_DEVTOOLS=0` to test plain development mode. These checks use ports 5577–5578 and 5677–5678.

Connect an MCP client to the corresponding endpoint. Choose **Create account**
without entering credentials. Use `list_sessions` and `list_instances` to
find Account, then `list_entries` to inspect the request command, `Settled`
and `Switch`. Compare `get_state` at the `Settled` sequence (`at`) with the
live model. Use `show_entry` with that sequence (`seq`) to see the sign-in
view, then `resume` to return to registration. Time travel displays an inert
snapshot; it does not undo database writes or replay commands.

## Choose the application language

Start either installed example with a language tag, for example:

```sh
EAU_LOCALE=es-AR pnpm --filter @effect-auth-ui/example-uicontext start
EAU_LOCALE=es-MX pnpm --filter @effect-auth-ui/example-effectcn start
```

The preview sets the document language, title and initial status before JavaScript runs.
The client provides that tag through `Localization.layer` once per mount. Spanish
messages load only for Spanish; English is the default even on a Spanish browser.
Regional tags control date formatting. Restart the preview and reload to change languages.

For opt-in detection, replace the tag with one of these modes:

- `EAU_LOCALE=auto`: choose English or Spanish per request from `Accept-Language`,
  honoring quality weights and preserving the region. The client keeps that choice.
  With no header, the browser chooses at mount instead.
- `EAU_LOCALE=browser`: use `navigator.languages` in order at mount. The initial HTML
  is English until JavaScript runs. Prefer `auto` to avoid that transition.

An explicit tag overrides detection. Unsupported preferences fall back to English.
Changing browser settings has no effect until you reload. This does not enable
browser translation or persist a language preference.

Verification follows the mounted language. Invitation email uses the recipient's
language if the server supplies it, otherwise the service default (English here).

## Try administration

No account becomes administrator automatically. Sign in to your fictional account and visit `/auth/requireSession` on that origin. Note only `value.subjectId`, never cookies or credentials. Stop the preview, then run `node scripts/bootstrap-admin.mjs example-uicontext '<subject-id>'` from the repository root (substitute `example-effectcn` for the other app). This only works for an active account when no administrator exists. Restart that preview and open **Administration** after sign-in. Use a second fictional account to test privilege changes or revoke sessions. Each app uses its installed `mountAdmin` and request layer. The demo supplies navigation, translations and styles.

## Try organizations

After signing in, open **Organizations**. Create an organization, choose it, reload and switch back to **Personal account**. Use **Manage** to edit member roles independently of ownership. Only a global administrator can search by name or ID across organizations. Managing a search result never switches the session to that organization.

## Try the role editor

As the owner, open **Manage** → **Roles and permissions**. Choose **New role**, enter a unique ID and select a permission. Review the changes and confirm. Assign the role to a member, then edit its permissions. Check the affected roles, member count and invitation count before confirming. Cancel to leave the saved role unchanged.

To delete a role, first remove member assignments, revoke active invitations that use it and remove it from any other role’s inheritance list.

## Check email verification

The launchers reject outgoing mail by default and expose no inbox endpoint. `EAU_TEST_INBOX` does not enable a mailbox or switch databases. The browser test above supplies an in-process `delivery` service to `launch` and confirms the signed-in address without sending real mail. To try verified invitations in your own integration, supply a private delivery service for fictional addresses. Invitation acceptance does not change the active organization.

## Select changed examples without deploying

From a clean checkout with a frozen install, before installing registry files or
stamping release versions, run:

```sh
pnpm exec nx run-many -t deployment-plan --outputStyle=static
```

Each target prints one JSON line with `example`, `hash` and `deploy`. No prior
hash means a first deployment. To compare with a previous run, set
`EAU_PREVIOUS_EFFECTCN` and `EAU_PREVIOUS_UICONTEXT` to the respective hashes
from the last successful deployment **for that environment**. Keep the hashes
as strings. Never advance a baseline on a failed or skipped deployment.

The targets always run, even when Nx has a cached build. Nx hashes app sources,
build configuration, shared library sources, Node and selected external dependencies.
The runtime input follows the local registry entries installed by the standalone
consumer test. A provider-only change selects that example; a shared server change
selects both. Updates to docs, unused registry entries or release stamps alone
select neither. Run both targets: `nx affected` alone cannot see runtime inputs.

Use the same toolchain and platform for comparisons. Remote controls are identified
by their registry references, not by mutable content fetched from the network.
This is a local selection report, not a deployment or a security check. It does not
provision a server or database, persist hashes, or change PR verification.

## Run the offline Worker checks

After installing both consumers as above, run from the repository root:

```sh
pnpm build:demo
pnpm test:workers
```

This checks the Node adapters and runs each portable backend in `workerd` with
temporary SQLite Durable Objects. It exercises registration, explicit login,
restart, organization persistence, quotas, session revocation and expiry. The
edge and Turnstile are simulated. The usual Node server needs no Cloudflare
bindings. See [Worker rehearsal](../docs/deployment.md#worker-rehearsal-not-deployment)
for the asset layout, required bindings and remaining activation gates.
