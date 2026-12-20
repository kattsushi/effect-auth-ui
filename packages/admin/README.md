# @effect-auth-ui/admin

Use with `@effect-auth-ui/core` and `effect@^4.2.1`. The npm package accepts your
session capabilities (`list`, `revoke`, `revokeAll`). The editable registry
session adapter and protected HTTP routes use `@yielded/auth@0.1.0-beta.50`.
The optional `admin-privileges-server` registry item installs editable policy code and
`@qadi/core@0.12.0` in your app. The npm package does not depend on Qadi.

## Directory only (server only)

Import `@effect-auth-ui/admin/Directory` for headless reads. Supply a live session Effect,
`search` and `find`, and your own `Authorization.Service` layer. No session repository,
revision lookup or privilege management is needed.

```ts
import * as Directory from "@effect-auth-ui/admin/Directory"
import * as Effect from "effect/Effect"

const users = Directory.make(requireSession, { search, find })
const matches = users.searchUsers("Ada").pipe(Effect.provide(authorization))
const detail = users.getUser(targetSubjectId).pipe(Effect.provide(authorization))
```

`Directory.make` also accepts the custom schema options below with a `Directory.Source`.
`Directory.User`, `Directory.makeUserSchema` and `Directory.DirectoryUnavailable` are
shared with the full Admin API. Each execution checks `users.read` for the live actor.

### Optional server pages

Return `dates: true` with a page to enable date sorting even if every row on that page predates timestamp storage.

Add `page(input, limit)` to the source to expose `pageUsers(input)` and the protected
`POST /auth/admin/page` route. Existing `searchUsers` and `/search` stay capped at 25.
Without the capability, the panel falls back to search without a count or navigation.

```ts
const users = Directory.make(requireSession, { search, find, page })
const matches = users.pageUsers?.({
  query: "Ada",
  page: 1,
  field: "name",
  match: "contains",
  status: "active",
  sort: "nameAsc",
})
```

Count and slice the same filtered snapshot, sorting by the requested key and then
subject ID. Return `{ users, total }` with up to 25 rows for that one-based page.
The directory checks `users.read`, validates the page length against the total and
applies the search projection. The HTTP layer adds the global assignment only if a
protected `isGranted` lookup is bound. It never derives organization roles.

The registry's `memberPages(sql)` targets the example members table. If your table
stores a real `createdAt` in epoch milliseconds, use `memberPages(sql, true)` with
the registry summary to enable creation dates and date ordering. The examples add a
nullable column at application bootstrap and set it on the member insert, never
from client input or session history. Unknown dates sort last in both directions.
The package does not change your account schema.

## Admin (server only)

Bind the live Yielded session Effect and stateful services **from the same account**.
The host supplies its directory and an `Authorization.Service` layer, for example
`roles.authorization` from the registry setup below. No HTTP routes or default grants are installed.

```ts
import * as Admin from "@effect-auth-ui/admin"
import * as Effect from "effect/Effect"
import { sessionSource } from "./auth/admin/sessions.ts"

// Account is your Auth.make(...) definition. The directory belongs to your app.
const inspect = Effect.gen(function* () {
  const account = yield* Account
  const api = Admin.make(account.requireSession, {
    ...directory,
    ...sessionSource({
      revision,
      repository: yield* Account.sessions.SessionRepository,
      persistence: yield* Account.sessions.StatefulSessionPersistence,
    }),
  })
  return yield* api.listSessions(targetSubjectId)
})
```

Each execution requires a verified actor and checks a global action before reading
or changing the target. Never substitute a client-supplied actor or cached claims.

- `users.read`: `searchUsers(query)` returns up to 25 matches. `getUser(id)` returns
  a user or `null`. Implement `search(query, limit)` and `find(id)` using parameterized
  queries against your own accounts, with deterministic ordering. By default only `subjectId`,
  `displayName`, `email` and `status` are returned.
- `sessions.read`: `listSessions(id, cursor?)` requests 25 sessions, returning IDs,
  timestamps and an optional `nextCursor`. No credentials or revisions are returned.
- `sessions.revoke`: `revokeSession(id, sessionId)` requests owner-scoped invalidation.
  Success does not confirm that a matching session existed.
- `sessions.revokeAll`: `revokeAllSessions(id)` uses `revision(id)` to read the target's
  current `SecurityRevision` from the same authority. Yielded checks and advances it.
  Surface stale conflicts instead of retrying automatically.

`find(id)` must return the requested subject or `null`. The package checks the projected
`subjectId` before any administrator-status lookup. A mismatch fails with
`DirectoryUnavailable` (HTTP `503 Unavailable`, no user data); a missing user still
returns `null` (HTTP `404 NotFound`). The application remains responsible for mapping
all fields to the correct account.

Map directory failures to `Admin.DirectoryUnavailable`. Run the revocations as root
commit operations, not inside a pending outer commit. Before exposing these operations
on the network, validate target IDs and cursors, enforce request origin and CSRF
protection, and record administrative actions without credentials.

### Custom user fields

`Admin.make(requireSession, source)` keeps the default `Admin.User` shape. To use
an application model, select the fields for each read on the server. The only
required field is the branded `subjectId`, which `makeUserSchema` supplies and
which your directory must return. It cannot be replaced by a custom field.

```ts
import * as Admin from "@effect-auth-ui/admin"
import * as Schema from "effect/Schema"

const common = { username: Schema.NonEmptyString }
const summary = Admin.makeUserSchema(common)
const profile = Admin.makeUserSchema({
  ...common,
  bio: Schema.optionalKey(Schema.String),
  newsletter: Schema.Boolean,
  birthDate: Schema.DateFromString,
})

type Directory = Admin.Source<typeof profile.Type, typeof summary.Type>

// Supply the same live session and stateful services as above.
const admin = Admin.make({ requireSession, source, userSchema: profile, searchSchema: summary })
```

`getUser` returns the profile or `null`. `searchUsers` returns only IDs and usernames
here. **Omitting `searchSchema` shares `userSchema` with search.** Pass a narrower
schema when detail fields must stay out of lists. Use the same pattern for other
views rather than passing an entire account record to the client.

Directory methods return decoded values (`Date`, not a date string). Decode wire
values at the storage boundary. Admin checks the type side of each schema; invalid
results fail with `DirectoryUnavailable`, without returning the row. Use nested
`Schema.Struct` fields for explicit projections. `Schema.Unknown` permits the
entire nested value. Never include secrets or security revisions in a view schema.

Keep presentation metadata separate. For example, a view can opt into a typed
subset of profile fields without granting permission to edit them:

```ts
type ProfileField = Exclude<keyof typeof profile.Type, "subjectId">
const additionalFields = {
  username: { label: "Username", type: "text" },
  bio: { label: "Biography", type: "textarea" },
} satisfies Partial<Record<ProfileField, { label: string; type: "text" | "textarea" }>>
```

These are read projections, not write permissions. The host must authorize and
validate edits separately. Session operations and global permissions are unchanged.

## Mount Admin HTTP routes

Pass the result of Yielded’s `Http.make`, your `Admin.make` directory and the
roles service from `makePrivileges` below. Bind both to the same live session.

```ts
import * as AdminHttp from "./auth/admin/http.ts"
import * as Layer from "effect/Layer"

const routes = Layer.merge(http.routes(), AdminHttp.routes(http, { users, roles }))
```

Use the full `routes` binding for the existing Admin panel. For a smaller client,
select only the layers you need and compose with `Layer.mergeAll`:

- `AdminHttp.directoryRoutes(http, { users, authorization })` mounts `search` and
  `detail` for `Directory.make` or `Admin.make`. Detail returns `{ user }`. Pass
  `isGranted: roles.isGranted` to include the actual `admin` boolean without mounting writes.
- `AdminHttp.sessionRoutes(http, { sessions, authorization })` mounts `sessions`,
  `revoke` and `revokeAll`. Use `makeSessions(requireSession, { repository,
  persistence, revision })` from `./auth/admin/sessions.ts` or pass the full
  `Admin.make` result as `sessions`.
- `AdminHttp.privilegeRoutes(http, roles)` mounts `grant` and `remove`. Use the
  protected operations from `makePrivileges`, not direct database writes. Mutation
  authorization must run inside the guarded transaction.

Every layer uses Yielded’s admission checks. Bind operations to the same live session
and supply a global authorization layer (for example `roles.authorization`). Do not
mount the combined and individual layers together.

The full layer adds protected POST routes under `/auth/admin` for `search`, `detail`,
`sessions`, `revoke`, `revokeAll`, `grant` and `remove`. It uses your search and
detail projections and `roles.authorization`. Your server provides the HTTP
runtime and initializes the database.

## Global administrators (server only)

`@effect-auth-ui/admin/Privileges` stores grants separately from user records and session
claims. It needs an Effect SQL client, not a specific user model. The reference
tests use SQLite. The driver is supplied by your server, not bundled with Qadi.

Run `yield* initializePrivileges` from the installed `src/auth/admin/privileges.ts` once during database setup, not per request.
It creates `eau_global_admins` and a single `eau_admin_guard` row. It grants no
access. In a trusted, one-time migration, provision the first verified active
subject explicitly with a bound parameter:

```ts
yield * sql`INSERT INTO eau_global_admins (subject_id) VALUES (${initialAdminId})`
```

Never use the first person to register or expose this migration as an endpoint.
Use stable, never-recycled Yielded subject IDs. Construct the service for each
request using your live session Effect and the same SQL client as the directory:

```ts
import * as Admin from "@effect-auth-ui/admin"
import { makePrivileges } from "./auth/admin/privileges.ts"
import * as Effect from "effect/Effect"
import * as SqlClient from "effect/sql/SqlClient"

const manage = Effect.gen(function* () {
  const account = yield* Account
  const sql = yield* SqlClient.SqlClient
  const access = yield* makePrivileges(account.requireSession, (id) =>
    sql`SELECT 1 FROM members WHERE id = ${id} AND status = 'active'`.pipe(
      Effect.map((rows) => rows.length === 1),
      Effect.mapError(() => new Admin.DirectoryUnavailable()),
    ),
  )
  yield* access.grant(targetId)
  const directory = Admin.make(account.requireSession, source)
  return yield* directory.getUser(targetId).pipe(Effect.provide(access.authorization))
})
```

`isGranted(id)` reads an assignment, not the account's active status. `grant(id)`
and `revoke(id)` are idempotent for authorized actors, except that granting a
missing or inactive subject fails with `InactiveSubject`. An inactive account
cannot use a saved grant. Remove assignments before deleting or reusing accounts.

The returned layer checks current active membership on every execution. It grants
only `Global` actions `admins.manage`, `users.read`, `sessions.read`,
`sessions.revoke`, `sessions.revokeAll`, `organizations.search` and `organizations.members.manage`. It does not grant organization selection or business-data access.

Pass `true` as the third argument to `makePrivileges(requireSession, isActive, true)` only when every active global
administrator should also receive `organizations.roles.manage`. Membership management
alone never grants it. For a narrower group, supply a separate global authorization
layer to Organizations instead.
For a different policy engine, import `@effect-auth-ui/admin/Privileges` and call
`Privileges.make({ requireSession, isActive, check })`. The package invokes
`check(subjectId, permission)` only for active, assigned global administrators.
Return an Effect of a boolean or fail with `AuthorizationUnavailable`. Grant management
uses this same decision inside the transaction, not a caller-provided layer.

Mutations acquire the guard row before checking the actor's current privileges.
Removing the last active administrator fails with `LastAdministrator`. A missing
guard or failed grant lookup fails closed. All role writers must use this protocol.
Coordinate user deactivation and deletion separately under the same lock: the
module cannot prevent changes made outside its transactions. Expose these methods
only behind server-side validation, CSRF protection and auditing.
