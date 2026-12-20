# @effect-auth-ui/organizations

Use with `@effect-auth-ui/core` and `effect@^4.2.1`. The contracts and direct
operations need no auth provider. Install the editable registry files for
protected HTTP groups and invitation mail with `@yielded/auth@0.1.0-beta.50`.
The `organization-membership-server` registry item installs editable role policy code
and `@qadi/core@0.12.0` in your app. The npm package does not depend on Qadi.
Bring your own Effect SQL client, live identity and delivery service.

## Install by capability

Start with `organization-membership-server`. Add only the server items you need;
`organizations-server` composes all four. Admin is not required.

| Registry item                     | Adapter        | Protected HTTP group  | Storage setup                             |
| --------------------------------- | -------------- | --------------------- | ----------------------------------------- |
| `organization-membership-server`  | `/Membership`  | `http-membership.ts`  | `Membership.initialize`                   |
| `organization-invitations-server` | `/Invitations` | `http-invitations.ts` | `Invitations.initialize` after membership |
| `organization-search-server`      | `/Search`      | `http-search.ts`      | Membership tables only                    |
| `organization-role-editor-server` | `/RoleEditor`  | `http-role-editor.ts` | `RoleEditor.initialize` after membership  |

Run setup before serving, with the same SQL client used for requests. For just creation,
selection, members, assignment and ownership:

```ts
import { organizationPolicy } from "./auth/organizations/membership.ts"
import * as Membership from "@effect-auth-ui/organizations/Membership"
import * as HttpMembership from "./auth/organizations/http-membership.ts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const routes = Layer.unwrap(
  Effect.gen(function* () {
    yield* Membership.initialize
    const organizations = yield* Membership.make({
      ...organizationPolicy,
      requireSession,
      isActive,
    })
    return HttpMembership.routes(http, { organizations })
  }),
)
```

Use `Layer.mergeAll` to add groups. Each accepts `http` and `{ organizations }` from
its own adapter's `make`. Invitations also require `{ identity, notify }` in the
same options object; pass the same live `verifiedEmail` to `Invitations.make` and
`identity`. Search checks `globalAuthorization` for `organizations.search` on every
call. Use the same session, activity checks, limits and policy across adapters.

For editable policies, first construct `const editor = yield* RoleEditor.make({
...organizationPolicy, ...identity, roleEditor: { actions: ["reports.read"] } })`. Pass `...organizationPolicy` and `loadRoles: editor.loadRoles` to membership and invitations instead of an external catalog.
The editor checks existing invitation storage inside each guarded preview and apply,
even when invitation endpoints are no longer mounted. SQLite and PostgreSQL support
editor-only setup; other dialects require readable invitation storage or fail closed.

Use `/Operations` with the combined registry file `http.ts`. In particular,
`Operations.initialize` still installs **both** membership and invitation tables.

## Organizations (server only)

Pass `Organizations.Options` to the adapter or omit for defaults.
Creation and local admin management are enabled, the current session keeps its
selection, and URL slugs are disabled. Set `organizationLimit` per creator and
`membershipLimit` per organization to positive safe integers; omit for no cap.
Set `keepCurrentActiveOrganization: false` to select newly created organizations or
`allowLocalAdminManagement: false` to reserve local management for owners.

Pass only `{ name, slug? }` to `create`. Names are trimmed (1–120 characters)
and may repeat. With `allowSlug: true`, supply up to 63 lowercase ASCII letters
and digits in groups separated by single hyphens. Set `allowCreation` to false
or provide an Effect policy on the subject. Only true permits creation; the
policy runs afresh for each valid request and propagates `AuthorizationUnavailable`.

Qadi combines the permissions of the roles assigned to each member. Ownership is
independent of roles. For example, both of these are valid memberships:

```ts
import type { Membership } from "@effect-auth-ui/organizations"

// Use verified subject IDs from your directory.
const contributor: Membership = { subjectId, roles: ["editor", "billing"], isOwner: false }
const founder: Membership = { subjectId: founderId, roles: [], isOwner: true }
```

Role IDs must be unique within a membership, nonempty, already trimmed and at most
100 characters. Colons, control characters and `owner` in any case are invalid.

The adapter must verify active accounts, enforce limits and unique IDs/slugs,
store per-session selection and enforce membership changes atomically. The creator
starts as owner; preserve an active owner. Local admins cannot change or grant
ownership. Global management alone grants neither selection nor business access.

## Protected HTTP routes

Merge this Layer with `http.routes()` from Yielded. Use the same live
`identity.requireSession` and `identity.verifiedEmail` for both the adapter and inbox.

```ts
import * as OrganizationsHttp from "./auth/organizations/http.ts"
import * as Layer from "effect/Layer"

const routes = Layer.merge(
  http.routes(),
  OrganizationsHttp.routes(http, { organizations, identity, notify }),
)
```

The host initializes storage and supplies `notify(invitation)`, an Effect returning
`"accepted"`, `"rejected"` or `"unknown"` after commit. Do not retry uncertain delivery.
Set `roleEditor: true` or `globalSearch: true` only with corresponding adapter support.
POST JSON under `/auth/organizations/`; send exactly `{}` to `list` and `inbox`.

## Combined operations

Run `yield* Operations.initialize` at setup with the same SQL client. This creates
only organization tables and a shared transaction guard, not global grants. Use live, verified subject **and**
session IDs, never values submitted by the client:

```ts
import { organizationPolicy } from "./auth/organizations/membership.ts"
import * as Operations from "@effect-auth-ui/organizations/Operations"
import * as Effect from "effect/Effect"

const example = Effect.gen(function* () {
  const teams = yield* Operations.make({
    ...organizationPolicy,
    requireSession: account.requireSession,
    isActive,
    options: { organizationLimit: 3, membershipLimit: 25, allowSlug: true },
  })
  const team = yield* teams.create({ name: "Support", slug: "support" })
  yield* teams.select(team.organizationId)
})
```

`listMine()` returns memberships' organizations; `current()` rechecks membership
and returns an organization or null. `select(null)` returns to personal context.
Creation preserves selection unless `keepCurrentActiveOrganization: false`.
Limits count organizations created (even after leaving) and all memberships
(including the creator). Only the creator is enrolled; there is no public join API.

The creator starts with `isOwner: true` and `roles: []`. Ownership is independent
of business permissions. Supply an optional trusted server-side
`loadRoles(organizationId)` to `make`: return an Effect of `Organizations.RoleDefinition` records
(`{ id, actions, inherits }`)
for exactly that organization, failing with `AuthorizationUnavailable` on lookup
errors. This replaces the default `admin` (members.manage) and `member` (no
permissions) presets. Never accept definitions from a client.

For another policy engine, supply a `Membership.ResolveRoles` function as `resolveRoles`
instead of spreading `organizationPolicy`. Resolve the complete catalog or fail with
`AuthorizationUnavailable`. Return `effective` (a map from role ID to inherited and
explicit actions) and `check(subjectId, permission, assigned)` (an Effect of a boolean).
The role editor validates effective actions against its server allowlist.

Use the returned
`authorization` layer with `Authorization.requirePermission` for business checks:
it verifies the live subject and combines only their current local assignments.
Neither ownership, global administration nor selection grants business rights.

Global management is off by default. To opt in, pass a trusted
`globalAuthorization: roles.authorization` layer to `Operations.make`,
for example from a separately initialized `@effect-auth-ui/admin/Privileges` adapter.
It must check live Global `organizations.members.manage` grants on the same SQL
client under the shared transaction guard. It never enrolls the actor.
An active-account lookup failure maps to `Organizations.Error` with reason
`Unavailable` for directory operations. Its Effect tag is `OrganizationError`.

Owners and explicitly authorized global administrators can call `listMembers(id)`, `listRoles(id)`,
`changeRoles(id, subjectId, roles)`, `setOwner(id, subjectId, isOwner)` and
`removeMember(id, subjectId)`. Role changes replace the complete assignment set;
use an empty array to clear it. IDs must be unique, known in this organization
and cannot be "owner". Update stored assignments before retiring a definition.
With delegation enabled, members with Qadi `members.manage` can manage non-owners
but cannot change ownership. They can assign only roles they directly hold;
`listRoles` limits their choices accordingly. Set `allowLocalAdminManagement: false`
to restrict management to owners and global administrators.

Removal clears assignments and selections across sessions. Membership changes
and account deactivation must coordinate on the same transaction guard row to preserve
an active owner.

### Edit organization roles

To store custom roles, run `yield* Operations.initializeRoleEditor` after
`initialize`. Pass `roleEditor: { actions: ["reports.read", "reports.write"] }`
to `make` on **every** request, including business checks and invitation acceptance.
Use a trusted server allowlist, not client input. Omit `roleEditor` to keep the
default adapter; combining it with `loadRoles` fails with `InvalidOptions`.

Only active owners or active accounts with Global `organizations.roles.manage`
can edit. Neither local nor global member management grants editor access.
The built-in `admin` and `member` roles are read-only. Custom roles can grant
`members.manage`, even through `admin`, only if explicitly allowlisted.
`allowLocalAdminManagement: false` still disables delegated member management.

1. Read `roleCatalog(id)` for the allowed actions, roles (including `editable`
   and effective actions), and opaque `revision`.
2. Call `previewRole(id, change, revision)`. For create or update, pass
   `{ kind: "create", role: { id: "analyst", actions: ["reports.read"], inherits: [] } }`
   or use `kind: "update"` with the same ID. For deletion use
   `{ kind: "delete", id: "analyst" }`. Unknown parents, cycles, invalid IDs,
   edits to presets and disallowed effective grants fail with `InvalidInput`.
3. Show the affected role IDs and member and invitation counts. Only after
   confirmation, call `applyRole(id, change, revision, impact.confirmation)`.
   It returns void. Existing assignments stay intact; changed permissions
   take effect on the next check. Live invitations to roles whose effective
   actions change are revoked in the same transaction, including descendants.

A stale revision or mismatched confirmation returns `Conflict`: refresh and
preview again. Deletion also returns `Conflict` until no member, live
invitation or inheriting role references the ID. Remove disallowed grants
before tightening the allowlist; incompatible stored policies fail closed.

### Member identity projection

`Membership.make` and `Operations.make` accept an optional `memberIdentities` callback.
After the manager check it receives `{ actor, organizationId, subjectIds }` inside the
transaction. Return an Effect containing a map keyed by those IDs. Project only
`name`, `email` and trusted `avatar` paths the actor is allowed to see. Omit
unavailable or restricted fields. The ID remains the key for all actions.

### Verified invitations

Pass `verifiedEmail(subjectId)` to `make` for the recipient inbox and acceptance.
Return an Effect that reads the account's **current verified** address or null
from the same transactional directory. Never use request data or cached claims.
A missing provider or lookup failure returns `Unavailable`; an unverified account
sees an empty inbox and cannot accept. Existing access needs no verification.

1. A member manager calls `invite(id, { email, roles })`. Choose zero or more
   distinct roles from `listRoles(id)`. The returned `Invitation` includes the
   normalized email (trimmed and lowercased), organization ID and name, roles, a non-secret
   `invitationId` and `expiresAt` in Unix milliseconds. Notify the recipient
   **after commit**. Do not log addresses or invitation payloads.
2. Managers can `listInvitations(id)` and `revokeInvitation(id, invitationId)`.
   Only one pending invitation per organization and normalized address is
   allowed (`InvitationPending`). Invitations expire after seven days.
3. The signed-in recipient calls `listMyInvitations()` and then
   `acceptInvitation(invitationId)`. The ID alone grants nothing. A mismatched,
   expired, revoked or consumed invitation returns `NotFound`.

Acceptance checks the inviter's active account, current management rights and
delegation limits again. It consumes the invitation and adds a non-owner with
the chosen roles atomically, without changing the current selection. A full
organization (`MembershipLimit`) or existing membership (`AlreadyMember`)
leaves both membership and invitation unchanged. Use the same trusted role
catalog, global authorization and options on manager and recipient requests.

### History and delivery

Run `Invitations.initialize` (or `Operations.initialize`) before using the updated
routes. It adds `eau_invitation_history` without reconstructing previously deleted
invitations. `invitationHistory(id)` is manager-only. It includes pending and expired
rows plus accepted, rejected and revoked decisions. Role changes that invalidate
invitations count as revocations. Archived email addresses, role IDs and timestamps
persist until the application removes them; set a retention policy before deployment.

- `rejectInvitation(invitationId)` requires the same verified recipient as acceptance.
  It consumes a live invitation without granting membership or changing selection.
- `resendInvitation(id, invitationId)` checks current permissions and returns the
  existing invitation. The HTTP handler calls `notify` once after commit. A resend
  does not extend the seven-day lifetime. A mail provider refusal is not a recipient rejection.
- `listInvitations` and `listMyInvitations` still return only live pending invitations.

### Send invitations with Yielded

Use the editable `invitation-mail.ts` file to supply the `notify` callback
in `OrganizationsHttp.routes`. The app owns the transport and recipient lookup.

```ts
import * as InvitationMail from "./auth/organizations/invitation-mail.ts"
import { EmailDelivery } from "@yielded/auth"
import * as Effect from "effect/Effect"

const notification = Effect.gen(function* () {
  const delivery = yield* EmailDelivery.EmailDelivery
  return InvitationMail.notify(delivery, { defaultLocale: "en" })
})
```

Set `recipientLocale` to a trusted lookup by recipient email, not the inviter's
language. A failed lookup or unsupported tag falls back to `defaultLocale`, then
English. Override `messages.en` or `messages.es` with a subject and a `text`
function of the organization name. `InvitationMail.message(email, name, options)`
only builds the redacted message; it does not send it.

The HTTP route notifies after commit. `notify` attempts delivery once and returns
`accepted`, `rejected` or `unknown`. An uncertain send is not retried and does
not cancel the pending invitation.

### Global directory

`search(query)` requires a live `Global` `organizations.search` grant from the supplied `globalAuthorization` Layer. Ownership and delegated membership management do not imply directory access. A trimmed query of 1–120 characters matches an exact ID or a literal name substring using the database's `lower` function. Exact IDs sort first, then name and ID, with at most 25 results. Only organization metadata is returned; membership and session selection are unchanged.
