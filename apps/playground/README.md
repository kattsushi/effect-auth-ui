# Try the local account flow

From the repository root, run `pnpm install` and `pnpm playground`. The preview
serves the built UI and Yielded routes together at `https://127.0.0.1:4173`.
The certificate is self-signed. Only use this loopback URL with disposable test data.

Create an account, then sign in explicitly. Registration doesn't prove email
ownership or start a session. The dashboard requests the signed-in user's claims
from the server. Sign out to revoke the session.

Accounts persist in `apps/playground/.data/accounts.sqlite` across restarts.
This demo creates its own tables, not production migrations. It uses a limited
offline password screen, not a breach database. It doesn't send email or expose
password recovery. Don't deploy the preview or use real credentials.

## Choose a language

Run `EAU_LOCALE=es-AR pnpm playground` for Spanish. The application selects the
language. Omit the variable for English. For optional detection, use
`EAU_LOCALE=auto pnpm playground` (request header first) or
`EAU_LOCALE=browser pnpm playground` (browser preferences at mount).
An explicit language tag takes precedence. Restart and reload to
change it. See [the installed examples](../EXAMPLES.md#choose-the-application-language).

## Provision the first local administrator

The demo never promotes the first person to register. Use fictional data only.
Sign in to an account you control, then open `/auth/requireSession` on the same
origin and note only `value.subjectId`. Never copy cookies or credentials.
Stop the preview. From the repository root run:

```sh
node scripts/bootstrap-admin.mjs playground '<subject-id>'
```

Replace `<subject-id>` with the verified subject ID. Use `example-uicontext` or
`example-effectcn` instead of `playground` for the corresponding isolated demo.
This local command accepts only an active subject in an existing database with
no grants. It cannot add a second administrator. Restart the same preview and open **Administration**.

The preview serves the protected Admin API under `/auth/admin/`. Requests are
same-origin JSON POSTs with `x-effect-auth-csrf: 1`. The server obtains the actor
from Yielded, not from the body. This loopback demo is not a production server.

## Run checks

`pnpm build:demo` builds Admin and Organizations in dependency order. Run it
before standalone type checks or tests on a fresh checkout; `pnpm check`,
`pnpm playground` and `pnpm test:browser` handle this automatically.

- `pnpm check` runs type checking, lint, formatting, unit and SQLite tests, and the docs build.
- `pnpm test:browser` builds the UI and runs Chromium against temporary databases on ports 4174, 4223, 4233, 4243, 4253 and 4263.
  Install Chromium first with `pnpm --filter ./apps/playground exec playwright install chromium`
  or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an existing Chromium binary.

The browser test uses a fresh account, restarts the auth handler against the same
database, verifies the protected read, reloads the page and checks sign-out.

## Compose optional routes

Choose one entry point for the server. Each returns `fetch` and `close` and accepts
`{ origin, filename }`. Close the handler when the application stops.

- `src/server/auth.ts`: `createAuthHandler` runs Yielded alone.
- `src/server/admin.ts`: `createAdminHandler` adds global administration.
- `src/server/organizations.ts`: `createOrganizationsHandler` adds organizations without global grants.
- `src/server/combined.ts`: `createCombinedHandler` (the default playground) explicitly supplies global management authority to Organizations. It does not grant membership or make foreign organizations selectable.

Both organization handlers accept `roleEditor: { actions: ["reports.read", "reports.export"] }`.
This server-side allowlist enables the policy table and three protected POST operations:
`roleCatalog`, `previewRole` and `applyRole`. Omit it to keep these routes disabled.
Include `members.manage` only to allow custom roles to manage members. Presets remain read-only.

Owners can edit their own organization. In `createCombinedHandler`, separately opt in with
`manageOrganizationRoles: true` to grant all active global administrators the specific
`organizations.roles.manage` permission. This does not provide access to business records.
Submit the catalog revision with the proposed change and confirm with the returned token.
On HTTP 409, reload and review again; never retry a mutation automatically.

The playground installs both packages to test every composition. Applications can keep just the chosen entry point, its imports and dependencies. Both organization handlers accept `organizationOptions`, for example `{ allowCreation: false }`. Only selected Layers initialize their tables. Both adapters share a transaction guard; its historical name does not indicate an Admin grant.

Use same-origin JSON POST requests with `x-effect-auth-csrf: 1` and the Yielded session cookie. Under `/auth/organizations/`, `list` returns the memberships' organizations and the current session selection. `create` accepts `name` and an optional enabled `slug`. `select` accepts `organizationId` or `null` to clear it. `members` and `roles` take `organizationId`. `changeRoles`, `setOwner` and `remove` also take the target `subjectId`; pass `roles` for the first and `isOwner` for the second. The acting subject always comes from the verified session.

Only the combined handler exposes `POST /auth/organizations/search`. Send `{ "query": "Studio" }` as a global administrator. This returns up to 25 organizations with only `organizationId`, `name` and optional `slug`. Search does not select an organization or grant access to it.

The demo enables optional slugs. Open `/?organizations` after signing in to create an organization, switch the current session or manage existing members. Global search requires a global administrator. Use fictional data. Open management to invite members or revoke pending invitations.

## Confirm an existing address

Registration and password sign-in do not require a verified email. An application
can pass an `EmailDelivery` service as `delivery` to `createAuthHandler`. Without
one, delivery is rejected. Never log message contents or proof material.

Use `beginEmailAddress` to bind the browser, then `requestEmailVerification`
and `completeEmailVerification` with the same flow, command, signed-in account
and binding cookie. Yielded verifies the code and the session authorizes only
confirmation of the existing identifier. These actions cannot add or replace an
address. Use `verifiedEmail(subjectId)` with the same SQL client for a current
verified address, not the session's email claim.

The demo generates ephemeral proof and binding keys. Restarting invalidates
pending flows. Its shared local request limit is not a production network policy.

## Choose the email language

Verification uses the mounted locale. Yielded renders the default English message.
For Spanish, the renderer handles the code inside the delivery boundary. To change
its wording, pass `verificationMessages` with an `es` or `en` entry containing
`subject`, `prefix` and `footer(minutes)`. No callback receives the code.

For invitations, configure `invitationMail` on `createOrganizationsHandler` or
`createCombinedHandler`. For example, with an application-owned directory:

```ts
const invitationMail = {
  defaultLocale: "en",
  recipientLocale: (email: string) => directory.preferredLocale(email),
}
```

The lookup returns an Effect with a language tag or `undefined`. A missing or
unsupported tag or a typed failure uses `defaultLocale`, then English. Regional
tags such as `es-MX` select the Spanish text. Never use the inviter's locale or
trust a request field for this lookup. To customize a notification, set
`invitationMail.messages.es` or `.en` to `{ subject, text: (name) => ... }`.
The name is the organization's display name; the message is plain text.

## Test invitations locally

Run `EAU_TEST_INBOX=1 pnpm playground` on a private machine. This switches to
an empty in-memory database and a local mailbox. Use fictional `.test` addresses
only. Open `https://127.0.0.1:4173/auth/_test/inbox` directly in a new tab and
refresh to see the latest 20 messages. Anyone using the local browser can read
all test messages. Never expose this server through a proxy or tunnel. Stopping
it discards the test accounts and messages. Normal startup uses the persistent
database and has no mailbox route.

The Organizations and combined handlers accept the same optional `delivery`
service as the account handler. Protected JSON POSTs under `/auth/organizations/`:

- `invite` takes `organizationId`, `email` and `roles`. The invitation is saved
  before notification. `accepted` only means the provider accepted the message;
  `rejected` or `unknown` leaves the invitation pending. Never retry automatically.
- `invitations` takes `organizationId`; `revokeInvitation` also takes `invitationId`.
- `inbox` takes `{}` and returns `verified` and `invitations` for the caller.
- `acceptInvitation` takes only `invitationId`. A verified match is required.
