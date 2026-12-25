# Install the local Effect Auth UI registry

**Starting from an empty folder?** [Build a standalone consumer](./greenfield.md)
with the official CLI, including a local preview of unpublished packages.

Views live under `src/ui/auth/`; server bindings live under `src/auth/`.
The npm scope and shadcn namespace
remain `@effect-auth-ui`. For earlier installations, review local edits first,
move your existing `src/ui/effect-auth-ui/` files to `src/ui/auth/` and update
imports before adding items. If `auth/` already exists, reconcile files manually;
do not overwrite either directory.

Choose **UiContext** (StyleX) or **effectcn** (Tailwind CSS) for each app.
Panel items install editable TypeScript views. Server items install bindings,
not a running authentication service. Full items combine both.
They share the same destination paths, so do not mix variants in one app.

## Serve the registry

Run `pnpm install --frozen-lockfile` at the repository root. The private
`packages/distribution` workspace pins both CLIs and the Stack Effect SDK.
`shadcn build` packages the editable sources and their dependency metadata.
`pnpm registry:build [OUTPUT]` runs the Nx target
`@effect-auth-ui/distribution:registry-build` from the workspace root.
Its Effect Platform executor calls the pinned shadcn CLI directly with Node.
Only this target disables caching: even a repeat build must check the destination.
Typecheck it with `pnpm exec tsc -p packages/distribution`. After installation,
`node packages/distribution/build-registry.ts OUTPUT` also works without pnpm
on PATH. For an independent check of the pnpm command,
install with `pnpm install --offline --frozen-lockfile --strict-peer-dependencies`
in a fresh checkout with a populated store. Do not link another checkout's
`node_modules`: pnpm validates absolute workspace paths.

The root `registry.json` points to the original TypeScript sources. Keep the
short aliases identical to their UiContext items except for the name.
The build needs no upstream downloads. Run `pnpm registry:build` for
`dist/registry`, or supply an empty directory. Non-empty outputs are refused:

```sh
out=$(mktemp -d)
pnpm registry:build "$out"
python3 -m http.server 4350 --bind 127.0.0.1 --directory "$out"
```

In your consumer, use Effect 4.2.2, TypeScript 7.0.2 with `allowImportingTsExtensions`,
`exactOptionalPropertyTypes` and `vite/client` types. Keep `tsx: true` to retain
`.ts` files; no JSX or React is required. Merge the settings below rather than
replacing an existing configuration.

At install time, shadcn fetches upstream `registryDependencies` and may change
your package manifest, lockfile or CSS. Inspect changes first with `--dry-run`.
Avoid `--overwrite` to protect local edits.

## UiContext

Use StyleX 0.19.2, `unplugin@2.3.11` (a peer) and the Vite plugin from `@stylexjs/unplugin/vite` with
`stylex({ lightningcssOptions: { targets: {} } })`. Import `src/styles.css`
from the client entry and include `:root { color-scheme: light dark; }`.
Use the same transform in Vitest. Tailwind itself is not required.

`components.json`:

```json
{
  "style": "new-york",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/styles.css",
    "baseColor": "neutral",
    "cssVariables": false
  },
  "aliases": {
    "components": "@/components",
    "ui": "@/ui",
    "utils": "@/lib/utils",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "registries": {
    "@effect-auth-ui": "http://127.0.0.1:4350/{name}.json"
  }
}
```

With the matching `@/*` → `./src/*` TypeScript path alias, run:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/sign-in
```

Use the same namespace for the other two views:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/sign-up @effect-auth-ui/uicontext/session
```

The short names `@effect-auth-ui/sign-in`, `@effect-auth-ui/sign-up` and
`@effect-auth-ui/session` remain aliases for UiContext. Both forms install the
same files, so choose one form per view.

UiContext Input brings Inline Notice transitively. The upstream shadcn items can also install `scripts/uicontext-lock.ts`. Review this optional update tool before using it; the UI does not need it to run.

## effectcn

Follow [effectcn's Vite setup](https://www.effectcn.com/docs/installation)
for Tailwind CSS v4, `@tailwindcss/vite` and `src/styles/tailwind.css`.
Use `"#ui/*": "./src/ui/*.ts"` and `"#lib/*": "./src/lib/*.ts"` under
`imports` in `package.json`. Configure both registries in `components.json`:

```json
{
  "style": "base-nova",
  "tsx": true,
  "rsc": false,
  "tailwind": {
    "config": "",
    "css": "src/styles/tailwind.css",
    "baseColor": "neutral",
    "cssVariables": true
  },
  "aliases": { "components": "#ui", "ui": "#ui", "lib": "#lib", "utils": "#lib/cn" },
  "registries": {
    "@effect-auth-ui": "http://127.0.0.1:4350/{name}.json",
    "@effectcn": "https://www.effectcn.com/r/{name}.json"
  }
}
```

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/sign-in @effect-auth-ui/effectcn/sign-up @effect-auth-ui/effectcn/session
```

The upstream base adds `tailwind-merge`, theme files and global CSS. The
adapter uses effectcn's Button and `inputVariants()` with an uncontrolled
HTML input so a render does not reset the password or put it in the model.

## Use either variant

Import `SignIn` from `./ui/auth/sign-in.ts` in your client entry.
Pass the host's HTML builder and its credential-free submit and switch messages:
`SignIn(h, { submit: Message.Submit(), switchMode: Message.Switch() })`.
The application reads and clears unnamed fields in its command handler.
See [the working host](./ui/effect-auth-ui/account/account.ts) and
[client](./ui/effect-auth-ui/account/client.ts). Review conflicts instead of
using `--overwrite`: shared files may contain your own changes.

## Show global notifications

Account, Admin and Organizations panels install `toasts.ts`, `toast-host.ts`
and the chosen provider’s Toast control. The incremental Organizations panels
share the membership panel’s host. Standalone views and servers do not install it.

Add `<div id="toasts"></div>` **outside** `#app`. In `src/client.ts`, mount one
host per page before starting any panels, even when several share the page:

```ts
import { mountToasts, notify } from "./ui/auth/toasts.ts"

const disposeToasts = mountToasts(document.querySelector<HTMLElement>("#toasts")!, "en")
```

Pass `onNotice: notify` to `mountAccount`, `mountAdmin` or `mountOrganizations`
for action feedback. Without a callback, messages stay inline. To avoid duplicate
announcements, do not dispatch the same notice again from a second handler.

Use `"es"` for a Spanish notification region. Call `disposeToasts()` when tearing
down the page, before mounting a replacement. To post from your own actions,
dispatch one event with a localized, user-safe message and a `success`, `danger`
or `neutral` variant:

```ts
window.dispatchEvent(
  new CustomEvent("effect-auth-ui:toast", {
    detail: { message: "Changes saved", variant: "success" },
  }),
)
```

## Strict UiContext installs

Run your project’s typecheck after `shadcn add`. If TypeScript reports **TS6133**
in `src/ui/uicontext/components/`, edit only the imports it identifies:

- `Toast.ts`: remove `localeSource` from the `./Locale.ts` import. Keep `labels`.
- `Avatar.ts`: remove `type AvatarPresence` from the `./AvatarGroup.core.ts`
  import. Keep the separate `AvatarPresence` re-export. Settings can also install Avatar.

Skip these edits if the upstream files are already fixed. Rerun typecheck with
`noUnusedLocals` enabled. Decline overwrites on later installs and review upstream
changes before merging them into your copies.

## Install account navigation by component

Choose the controls your application uses. For effectcn, replace `uicontext/` with
`effectcn/` in each command. Do not install both variants in the same directory.

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/user-avatar
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/user-button
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/settings
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/theme-switcher
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/theme
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-switcher
```

`UserAvatar(h, user)` renders an image or initials. `mountUserButton` accepts a user
or guest, actions and `onPick`. Use `variant: "full"` for a name and email beside the avatar, or omit it for the header icon. `mountSettings` takes the current section and labeled
tabs with destination URLs. It uses the Tabs component installed from the selected registry. Supply the content, layout and routes in your app. Each mount returns a cleanup function.

Install `theme-switcher` alone for the three icon tabs. Call
`mountThemeSwitcher(root, { value: "system", onChange })` and keep its cleanup
function. The component needs only the provider’s Tabs and Effect. It never writes
to storage. Set `spanish: true` for Spanish labels.

For saved preferences, install `theme`, run `initializeTheme()` once and pass
`selectTheme` as `onChange`. To embed the same row in `mountUserButton`, supply
`mountTheme: (root) => mountThemeSwitcher(root, { value: document.documentElement.dataset["preference"] ?? "system", onChange: selectTheme })`.
`mountAppearance(container, spanish)` renders SVG previews using the installed effectcn RadioGroup or UiContext Buttons. System follows the device; Light and Dark override it. Pass a third argument `onSelect` to handle changes without writing to browser storage.

The menu handles cleanup. Omit `mountTheme` for a menu without the switcher.
`mountAppearance(element, false)` remains a separate settings card.

The switcher keeps `OrganizationSwitcher` and also installs `mountOrganizationSelector`
in `src/ui/auth/organization-selector.ts`. Pass only memberships from the live session.
If the app needs to load or switch memberships independently of the panel, add
`@effect-auth-ui/organization-membership-client` for `listMemberships` and
`selectOrganization`. The server must authorize every change. See [the examples](../apps/EXAMPLES.md).

## Share a profile between the Account panel and server

Choose `account-server` for the editable server binding, `account-panel` for the
connected browser, or `account-full` for both. The panel installs the `account` files and declares the npm requirements.
The server installs `server.ts` and `mail.ts` under `src/auth/account` and no
controls. Add `@effect-auth-ui/mutation-http` separately for custom protected routes. Neither installs Admin,
Organizations, a database driver or Qadi. For controlled views alone, keep using
`sign-in`, `sign-up` and `session` without the Account package.

For any item with local package dependencies, use the [tarball-backed registry](./greenfield.md#1-serve-a-disposable-registry).
Preinstalling a package alone does not stop shadcn resolving `0.1.0-beta.1`.

```sh
# Choose one command. Omit the style prefix for the default UiContext client.
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/account-server
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/account-panel
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/account-full
```

With `account-full`, call `mountAccount()` in the browser as shown below. In
`src/server.ts`, import only the pure profile module from the installed client:

```ts
import { Http, Password } from "@yielded/auth"
import { makeAccountServer, verifyExistingEmail } from "./auth/account/server.ts"
import { makeProfile } from "./ui/auth/account/profile.ts"

const profile = makeProfile()
export const { account, sessions } = makeAccountServer(profile, {
  reset: Password.resetCode(),
})
export const verification = verifyExistingEmail(account.sessions, {
  policy: sessions.policy,
  email: (claims) => claims.email,
})
export const http = Http.make(account, { origin: "https://example.test" })
export const routes = http.routes()
```

The installed `profile.ts` calls Yielded’s `AuthContract.make`. The browser’s
`account/client.ts` calls `Client.make`; the server binding combines
`Sessions.stateful`, `Email.makeAddresses` and `Password.make` with `Auth.make`.
These calls are editable in your app, not factories in the Account package.

For `account-server` alone, supply your own matching contract. To use the same
defaults without installing controls, copy the [pure profile](./ui/effect-auth-ui/account/profile.ts)
to `src/profile.ts` and change the profile import above to:

```ts
import { makeProfile } from "./profile.ts"
```

The factory keeps the namespace typed as `string`, not a literal-specific RPC
contract. Use the same namespace on both sides. If you customize it, pass it to
both `makeProfile(namespace)` and `mountAccount({ namespace })`. Do not change
an existing session namespace during an upgrade. Keep the profile module free
of secrets, database imports and browser-only code.

This defines a stateful Yielded service, not a running server. Use your real
trusted origin, provide the required persistence, verification, hashing, mail
and policy Layers, and serve the routes. Password management requires reset
configuration; the shared contract exposes no password reset action. See the
[Account package](../packages/account/README.md) for the verification Layer.
When installing the other half later, decline overwrites of customized files.

## Connect all three account views

Use `account` (UiContext), `uicontext/account` or `effectcn/account` instead of
installing three leaves and writing your own host. The leaves still work without
the Account package. Pick one provider: they share `index.ts` and `account-views.ts`. If you
edited either file, inspect the diff and merge changes manually. Never force an
overwrite. The bundle does not import your standalone `sign-in.ts` wrapper;
import your edited `SignIn` directly in `account/account.ts` if you use one.

Use the [local tarball registry](./greenfield.md#1-serve-a-disposable-registry)
to install the Account package and its peers along with the host:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/account
```

Keep your provider styles and add a single `<div id="app"></div>` to the page.
In `src/client.ts`:

```ts
import { mountAccount } from "./ui/auth/account/mount.ts"

mountAccount()
```

The installed `index.ts` binds the selected controls. No provider name or view
map is needed. For custom messages use `mountAccount({ locale: "es", messages: accountEs })`
with your own catalog. The locale alone does not translate the UI. For an existing
Effect UI host, import `Account` from `account/account.ts` and provide the
`createRequests()` layer from `account/client.ts` when mounting it.

Set `mountAccount({ minimumPasswordLength: 15 })` to mirror your server's minimum on the registration field. It works with the built-in screen switch or with `switchHref` links. It does not change sign-in or enforce server policy. Omit the option if your server has no minimum.

The browser restores the session on mount. Serve the matching Yielded Auth
contract on the same origin. Import `makeProfile` from `account/profile.ts`
on the server and use `makeProfile().AuthApi`. The default namespace is
`account`. This installs no server, database, password policy or mail service.

For application navigation, `mountAccount({ onRequestSettled(screen) { /* ... */ } })`
reports the resulting screen after each Account request. Only `dashboard`
represents a confirmed session. This optional callback receives no claims or
credentials. It does not run for a local form switch or authorize any request.
Check the live session again on protected entry and enforce permissions on the server.

### Replace the registration name with a company

Edit the installed files under `src/ui/auth`. First, in
`account/profile.ts`, keep the existing Schema import and replace only `fields`:

```ts
export const fields = {
  registration: Schema.Struct({ company: Schema.NonEmptyString }),
  claims: Schema.Struct({ displayName: Schema.String, email: AuthSchema.Email }),
}
```

In `account-views.ts`, replace the registration-only **Display name** field in
`credentials` (used by `SignUp`), not the name in `Session`:

```ts
register && field("company", "Company", "text", "organization", 80)
```

In `account/client.ts`, update the invalid-registration message and the reader:

```ts
function readRegistration(): typeof fields.registration.Encoded {
  return { company: String.trim(read("company")) }
}
```

The old `displayName` payload now fails type checking. The DOM ID must match
`read` exactly; TypeScript cannot check that string against the rendered form.
Submit a test company and check that the browser returns to sign-in. Your server
must validate and handle `company` at registration and still supply `email` and
`displayName` from trusted account data for the session. Do not spread the
registration payload into claims. `company` is not a session field.

## Optional language files

Install just the add-ons you need, after their matching connected items. The names
are identical for UiContext and effectcn. They never install or replace controls.

```sh
# For an application with account installed:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/account-es
# For admin-panel or organizations-panel, respectively:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-es
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/organizations-es
```

```ts
import { mountAccount } from "./ui/auth/account/mount.ts"
import { accountEs } from "./ui/auth/account/account-es.ts"

mountAccount({ locale: "es-AR", messages: accountEs })
```

Use `adminEs` from `admin-es.ts` or `organizationEs` from `organization-es.ts`
with the corresponding mount. The latter includes the role editor messages.
Edit these typed files directly. Keep password requirements, navigation links
and application notices in your own code. No catalog is needed for English.

For optional Effect locale selection, add `@effect-auth-ui/localization`. Its
`localization.ts` exposes `Locale`, `layer(tag)` and `preferred(languages)` for
English and Spanish. Pass `navigator.languages` only when opting into detection.
A locale is not a catalog: the application still selects which messages to load.

## Admin backend and full installation

These are local preview entries. The `0.1.0-beta.1` packages are not published. Resolve them
from local tarballs for testing; the commands below assume a configured registry.
Choose one starting point, not every command:

```sh
# Search and details, no session store, Qadi, SQL driver or UI
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-directory-server
# Stateful session operations or global privileges, independently
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-sessions-server
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-privileges-server
# All three, plus the protected HTTP composition
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-server
# Or include the connected panel. Pick one style.
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/admin-full
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/admin-full
```

The unmodified `admin-panel` expects the full server contract, including administrator
status and session operations. With only the directory installed, use the controlled
user list and render only the fields returned by the directory. `UserDetails` requires
a real `isAdmin` value and privilege controls. Do not assume `false` or an empty list
when the corresponding operations are absent.

The three individual entries install headless operations under `src/auth/admin/`.
They do not expose endpoints by themselves. Bind a fresh session on every request,
provide the authorization Layer and use the [individual route Layers](../packages/admin/README.md)
if you need HTTP (`admin-server` installs `admin/http.ts` and the shared Yielded transport). For the full server:

```ts
import { adminRoutes } from "./auth/admin/routes.ts"

const admin = adminRoutes(http, { requireSession, isActive, users, sessions })
```

The installed `privileges.ts` passes a `check` callback to
`Privileges.make` from `@effect-auth-ui/admin/Privileges`. It calls
`Qadi.resolveRoleGraph` and `Qadi.check` from `@qadi/core` for global
permissions after checking the live assignment and active account.

Merge this Layer with your account routes. Supply your own SQL client, account services,
active-user lookup, `users.search` and `users.find`, and the same account's session
repository, persistence and security revision lookup. Run `initializePrivileges` separately
when provisioning. Bootstrap the first administrator out of band. Installation does not
run migrations, expose a public bootstrap endpoint or start an HTTP listener.

Edit the detail and search schemas in `directory.ts` independently. If you change fields,
update the panel decoder and rendering too. Keep session validation, permission checks,
projection and transactional writes in the npm packages. Mount the client as shown below.
Review conflicts before adding to an existing installation; do not overwrite custom files.

## Connected Admin panel

Choose one command for your configured application. The bare `admin-panel` name uses UiContext.

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/admin-panel
# Or, in an effectcn application:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/admin-panel
```

```ts
import { mountAdmin } from "./ui/auth/admin-mount.ts"

mountAdmin()
```

This mounts into `#app` and searches on startup. To customize it, call
`mountAdmin({ locale: "es", messages: { title: "Administración" } })` instead.
Locale formats dates; untranslated messages stay in English. For native Effect UI
composition, use `AdminPanel` from `admin-panel.ts` with the `createAdminRequests()`
layer from `admin-client.ts`. For localization, pass the same options to
`createAdminPanel` and `createAdminRequests`.

Serve the [protected Admin routes](../packages/admin/README.md) on the same origin
at `/auth/admin`. The browser uses the current session; the panel neither signs in
users nor grants initial privileges. No Account or Organizations UI is required.
The default projection reads `subjectId`, `displayName`, `email` and `status`.
For custom fields, edit the `Detail` decoder in `admin-client.ts` and the explicit
`additionalFields` list in `admin-panel.ts`. The optional `emailDomain` illustrates
this pairing. Only disclose approved fields on the server.

The panel includes the controlled `admin` layout. Review shared file conflicts if
you already customized a pane. To supply your own state and requests, install
only the views below.

## Admin views

Install just the pane you need, or install `admin` for the composed layout.
Choose one provider per app. Every bare Admin item name aliases UiContext.

| Item                 | Export and arguments                       | Controls         |
| -------------------- | ------------------------------------------ | ---------------- |
| `admin-user-list`    | `UserList(h, { model, actions })`          | Button and Input |
| `admin-user-details` | `UserDetails(h, { model, actions }, user)` | Button           |
| `admin-sessions`     | `Sessions(h, { model, actions }, user)`    | Button           |

Import each function and its corresponding `UserListProps`, `UserDetailsProps`
or `SessionsProps` from `./ui/auth/<item>.ts`. Details takes an
`AdminUser` from `admin-types.ts`; sessions needs only its subject ID and email.
The two mutation panes share `admin-confirm.ts`. Each pane works without the
others, account views, a controller or a server implementation.

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/admin-user-list
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/admin-user-details
# In a separate effectcn consumer:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/admin-sessions
```

For the complete layout instead:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/admin
# Or, in an effectcn consumer:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/admin
```

`@effect-auth-ui/admin` aliases UiContext. Import `Admin`, `AdminModel` and
`AdminActions` from `./ui/auth/admin.ts`. Render
`Admin(h, { model, actions })`. Edit the layout in `admin.ts` and the provider controls
in `admin-buttons.ts` and `admin-input.ts`. Directory views also install the provider Table control and `admin-table.ts`; individual detail and session views do not. Stack Effect is unchanged.

The host updates the draft on `query`, searches on `search`, loads details on
`select`, and appends session pages on `more`. Supply timestamps in epoch
milliseconds and only approved label/value pairs in `additionalFields`.
`request` stages a mutation in `model.confirm`; clear it on cancel or target
change. Only `confirm` should submit the staged action. Recheck the target and
enforce authorization on the server. Use `busy` and `notice` for feedback.

Style `.admin-layout` as a single column on narrow screens, with
`.admin-users` beside `.admin-details` when space permits. Let
`.admin-search`, `.admin-results button`, `.admin-fields`,
`.admin-sessions` and `.admin-confirm` wrap long content. Highlight
`[aria-current="true"]` separately from keyboard focus.

## Install Organizations incrementally

Start with membership, then add only the operations you need. A panel and a server
are separate choices. Neither installs Admin. These are preview entries: the local
`0.1.0-beta.1` dependencies are not on npm. The commands assume a configured registry and
resolvable packages. Use a local registry copy with tarball paths for unpublished
packages when testing. Do not change the canonical metadata for a local test.

```sh
# Membership only: pick either end or both.
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/organization-membership-server
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-membership-panel

# Example: add invitations later.
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/organization-invitations-server
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-invitations-panel
```

Replace `uicontext/` with `effectcn/` to use the other style. Do not mix styles in
one destination. For the other additions use `organization-search` or
`organization-role-editor` with the same `-panel` and `-server` suffixes.
Assigning existing roles is part of membership; editing role definitions is not.
Search requires an application-provided global policy, not a global Admin panel.
Installing a search view does not give a member access to other organizations.

For the complete server choose `@effect-auth-ui/organizations-server`. To include
the existing connected client choose `@effect-auth-ui/uicontext/organizations-full`
or `@effect-auth-ui/effectcn/organizations-full` instead. This is not a migration:
review `shadcn add --dry-run` first. If the CLI asks to overwrite a customized
file, decline and reconcile the changes yourself. Never pass `--overwrite` to
preserve local edits.

### Mount a panel

Use a page with `#app` and a signed-in session. For membership alone, import
`mountOrganizationMembership` from `./ui/auth/organization-membership.ts` and
call it without arguments. The search, invitations and role editor additions
also provide zero-argument `mountOrganizationSearch`, `mountOrganizationInvitations`
and `mountOrganizationRoleEditor` functions. Each mounts membership plus one
addition. To show multiple additions on the same page, mount only once:

```ts
import { mountOrganizationMembership } from "./ui/auth/organization-membership.ts"
import { createOrganizationSearchPanel } from "./ui/auth/organization-search-panel.ts"
import { createOrganizationInvitationsPanel } from "./ui/auth/organization-invitations-panel.ts"

const options = { locale: "es", messages: { create: { create: "Crear organización" } } }
mountOrganizationMembership({
  ...options,
  search: createOrganizationSearchPanel({ locale: "es" }),
  invitations: createOrganizationInvitationsPanel({ locale: "es" }),
})
```

Pass each child its own partial `messages`; missing strings use English. Add
`roleEditor: createOrganizationRoleEditorPanel()` from `organization-role-editor-panel.ts`
only if installed. Invitations use the default `account` profile unless you pass
`api: profile.AuthApi` to the invitations factory or standalone mount. Match the
namespace and claims of your server. Both the invitations panel
and the connected Organizations panel install `src/ui/auth/account/profile.ts`.
For a custom namespace, use the installed factory in your client entry:

```ts
import { makeProfile } from "./ui/auth/account/profile.ts"

const profile = makeProfile("my-app")
```

Membership and search require only Effect
apart from the installed visual controls. Invitations need Account and Yielded.
The editor uses the Organizations contract with core and Yielded, not Account. None of these browser panels requires Qadi or a SQL driver.

### Connect the server

Use `src/auth/organizations/membership.ts` for membership alone. Provide the
application's `SqlClient` and run `initializeMembership` during schema setup, not
on each request. Mount `membershipRoutes(http, options)` with a protected HTTP
transport and a session lookup backed by the current request. The application
chooses the database driver. The default server bindings use Qadi for live role
checks and the editable `auth/account/mutation-http.ts` for protected transport; they do not install Account screens.
In `membership.ts`, `organizationPolicy.resolveRoles` uses `@qadi/core` directly
to resolve the current organization’s graph, flatten inherited permissions
and check assigned roles. Invitations and role editing share this policy.

For the full server, `src/auth/organizations/routes.ts` exports
`initializeOrganizations` and `organizationRoutes(http, options)`. Supply verified
email lookup, invitation notification, role editor configuration and the global
authorization policy. Do not mount the individual routes a second time. When
composing a subset with the editor, pass its `loadRoles` to both membership and
invitations so assignment and acceptance use the same live definitions. See the
[package guide](../packages/organizations/README.md) for the individual services.

## Connected Organizations panel

Use this when you want a working browser client rather than just controlled views.
Use the [local registry with tarballs](./greenfield.md#1-serve-a-disposable-registry).
Provide `@effect-auth-ui/core` and `@effect-auth-ui/organizations` from those
tarballs if not already installed. The panel declares Account, Yielded and Effect.
Choose one command:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organizations-panel
# Or, in an effectcn application:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/organizations-panel
```

```ts
import { mountOrganizations } from "./ui/auth/organization-mount.ts"

mountOrganizations()
```

This mounts into `#app` using the current session. Serve the default Account API
(namespace `account`, with an email claim and existing-address verification) and
[Organizations routes](../packages/organizations/README.md) on the same origin.
No visual Account or Admin installation is required. If your application already
has a compatible profile, pass `api: profile.AuthApi` to use it instead.

Creation, selection, membership, role assignment, email verification and invitations
use the base routes. Global search and role editing default to off. To enable them,
match the optional routes configured on your server. For example, **instead** of
the default call:

```ts
mountOrganizations({
  globalSearch: true,
  roleEditor: true,
  locale: "es",
  messages: { host: { title: "Organizaciones" } },
})
```

These switches control the UI and requests, not authorization. The server still
checks permissions. A denied or missing role catalog hides the editor without
removing role assignment. Supply translations separately; locale formats dates
and accompanies verification requests, and missing messages remain in English.

For native Effect UI composition, use `OrganizationsPanel` from `organization-panel.ts`
and the `createOrganizationRequests()` layer from `organization-client.ts`. With
custom settings, pass the same options to `createOrganizationsPanel` and
`createOrganizationRequests`. The installed `organizations.ts` binds the views
statically. Review shared file conflicts if you previously installed individual panes.

## Organization pages and tabs

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organizations-panel @effect-auth-ui/uicontext/organization-tabs
```

Replace both `uicontext/` prefixes with `effectcn/` for the Tailwind variant.
`organization-tabs` installs the provider’s Tabs. The panel installs Table for members
and sent invitations. When upgrading, reconcile `organization-members.ts` and
`organization-invitations.ts` with your edits and add the matching `organization-table.ts`.
Never mix adapters from different registries.

Without routing options, management still opens inline. Supply `onManage` to open an
organization page instead. On that page pass `workspace: { key, section, onReady }`:

- `key` is `@slug` for a membership, or the exact organization ID. Nonmember lookup requires authorized global search.
- `section` is `settings`, `people` or `roles`. The profile is read-only. People combines membership actions and outgoing invitations. Roles edits policy definitions, not assignments.
- `onReady(target, canEditRoles)` runs after the management response. Mount `mountOrganizationTabs(root, { label, current, items, onPick })` here. Each item has an `id` and `label`. Show Roles only when `canEditRoles` is true. Use `onPick` to navigate and call the returned cleanup function before replacing the mount.

When `onManage` is set, creation suggests a slug until you edit it. Enable slugs on your server or clear the suggestion to use an ID. People filters apply only to returned members and invitations, not to the global directory. The effectcn panel installs Select and Dialog. UiContext uses FormControls.Select and expands forms in place.

Managing never selects a membership. Keep incoming invitations on the personal page.

## Organization views

Install a single view or choose `organizations` for the composed layout. Bare names use UiContext. Pick one provider per application and review shared file conflicts rather than overwriting your changes.

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-switcher
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-role-editor
# Or install the layout in an effectcn application:
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/effectcn/organizations
```

Each individual view takes `(h, { model, actions })`. Import it from `./ui/auth/<item>.ts`.

| Item                       | Export                   | Host responsibility                                                               |
| -------------------------- | ------------------------ | --------------------------------------------------------------------------------- |
| `organization-create`      | `OrganizationCreate`     | Send the name and optional slug, then refresh the list and current selection.     |
| `organization-switcher`    | `OrganizationSwitcher`   | Pass memberships only. Map personal account (`undefined`) to `null` on the wire.  |
| `organization-search`      | `OrganizationSearch`     | Show to global administrators. A result opens management, not a session switch.   |
| `organization-members`     | `OrganizationMembers`    | Confirm removal or ownership changes for the intended subject and organization.   |
| `organization-roles`       | `OrganizationRoles`      | Keep the draft separate from saved roles. Do not silently drop unavailable roles. |
| `organization-role-editor` | `OrganizationRoleEditor` | Preview changes to role definitions and confirm their impact before saving.       |

`Organizations(h, { switcher, create, search, management })` takes the individual view props. Only `switcher` is required. Pass `{ target, members, roles }` for management; omit `roles` until editing a member. Clear drafts and confirmations when the management target changes. These files contain no network or authorization code. Enforce every action on the server, including when the host hides or disables a control.

### Edit role definitions

Use `organization-roles` to assign roles to a member and `organization-role-editor` to define what those roles grant. The `organizations` bundle includes both.

Mount the editor only for owners or global administrators with explicit role-management permission. Use the server’s catalog for the management target, not the active session organization. Offer only the permissions the application enables.

Preview the draft or deletion against the catalog revision. Show affected roles, member updates and invitation revocations, including inherited effects. On confirmation, submit the same request with `impact.confirmation`. Discard the preview if the draft, target or catalog changes. The server must reject deletion while members, active invitations or other roles still reference the role.

English is built in. For Spanish, copy [organization-role-editor-es.ts](../registry/ui/effect-auth-ui/organizations/organization-role-editor-es.ts) next to the installed editor and pass `messages: roleEditorEs` from your host. The controlled `organizations` item does not install the translation or the host.

## Scaffold a Stack Effect package instead

From the repository root, build and serve the SDK-generated catalog:

```sh
out=$(mktemp -d)
node packages/distribution/catalog.mjs "$out/catalog.json"
python3 -m http.server 4352 --bind 127.0.0.1 --directory "$out"
```

The SDK uses Effect 4.2.0 in isolation. Unlike shadcn, this package bundles the
reviewed UiContext sources, MIT notice and a type-only fix for `Locale.ts`.
The target uses `defineTargets` and `buildCatalog`, not a dependency on Labs.
In a separate terminal, outside your existing repository:

```sh
pnpm dlx stack-effect@0.30.0 create example \
  --catalog official \
  --catalog effect-auth-ui=http://127.0.0.1:4352/catalog.json \
  --target effect-auth-ui/auth-ui --runtime node --package-manager pnpm \
  --typescript 7 --yes --no-git
```

Inspect `example/packages/auth-ui` before installing. With a custom catalog,
`--yes` skips Finalize, including installation. The project remembers the
catalog URL, so keep the same address available for later CLI operations.
The package exports TypeScript source. Its consuming application must compile
the source with StyleX and provide authentication; this is not a server scaffold.

## Verify distribution

Run `node --test scripts/registry.test.mjs` from the repository root.
This checks all routes, Stack Effect's pinned sources and the unmodified
`FormControls.ts` from UiContext Input. It compiles the generated package with the
examples’ TypeScript 7 compiler and only its declared dependencies. TypeScript
6 may report TS2589 in Effect UI declarations.

The Stack builder reads the complete [reviewed inputs](../scripts/uicontext/)
from PR #31, captured from `https://uicontext.com/r/{name}.json` (2026-12-24).
They retain the [UiContext MIT notice](../THIRD_PARTY_NOTICES.md#uicontext).
This does not change shadcn's external URLs. Missing files fail without a network fallback.

Run `node scripts/check-uicontext.mjs` separately to compare all three live documents
against the pins. It writes nothing and exits silently on a match. A nonzero exit
reports changed names (`UiContext drift: ...`) or a fetch error. Review the upstream
diff before updating the complete documents and pins together.

The Stack builder verifies the entire Button, Input and Inline Notice documents
before selecting files. It excludes only the reviewed `uicontext-lock.ts`
update helper: that tool can access the network, Git and application files.
It is never run or distributed by this catalog. Other targets outside
`~/src/ui/uicontext/` are rejected. Even a change to the excluded helper
invalidates the pin. Review the UI changes, license, dependencies and helper
before accepting a new snapshot; do not just replace the hashes.

The live test also runs the pinned CLI against Official and the generated catalog.
Official provides the workspace target and [requires CLI 0.29.0 or newer](https://stack-effect.lloydrichards.dev/catalog-registry).
For offline tests without the live CLI step, set `UICONTEXT_SNAPSHOTS` to a directory with the pinned
`button.json`, `input.json` and `inline-notice.json`. The catalog command also
accepts that directory as a second argument. Review upstream changes before
updating any SHA-256 pin.

## Preview both installed variants locally

Follow the two shadcn setups above in separate, trusted Vite projects. Install
the three account items in each. From this repository, run:

```sh
node scripts/preview-variants.mjs /path/to/uicontext-app /path/to/effectcn-app
python3 -m http.server 4388 --bind 127.0.0.1 --directory PATH
```

Replace PATH with the printed directory. Open `/components/` and `/effectcn/`.
Rebuild after edits. The command checks our installed files against this
checkout and builds both examples in temporary directories without installing
packages. Each example has its own document so Tailwind and StyleX cannot
restyle Starlight. Use fictional details. Do not publish the generated site.

Normal `pnpm docs:dev` and `pnpm docs:build` keep the shared HTML demo
and need neither consumer. A missing or stale consumer fails the explicit
command instead of presenting standard controls as a library preview.

## Verified invitations

Install `organization-invitations` for managers, `organization-inbox` for
recipients or `email-verification` for the existing account address. Each is
independently selectable under `uicontext/`, `effectcn/` or the default
UiContext alias. The `organizations` bundle includes all three. For example:

```sh
pnpm dlx shadcn@4.24.1 add @effect-auth-ui/uicontext/organization-inbox
```

These are editable views, not authorization checks. Connect their actions to
your host. The server verifies the current address and delegation on acceptance.
