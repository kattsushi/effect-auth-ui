# @effect-auth-ui/core

Core needs only Effect. `@effect-auth-ui/account` provides validation and client outcomes.
Install `account-server` and `mutation-http` from the shadcn registry for Yielded Auth integration.

## Authorize a verified subject

Decode a nonempty subject or session identifier with `SubjectId` or `SessionId` from `@effect-auth-ui/core/Identity`.
The brand preserves compatibility with existing sessions; it does not authenticate
anyone. Only use an ID from a verified session.

```ts
import * as Authorization from "@effect-auth-ui/core/Authorization"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import * as Effect from "effect/Effect"

const guard = (subjectId: SubjectId, organizationId: string) =>
  Authorization.requirePermission(subjectId, {
    action: "members.read",
    scope: { _tag: "Organization", organizationId },
  }).pipe(Effect.provideService(Authorization.Service, { check: checkCurrentPermission }))
```

The policy runs **each time the Effect runs**.
Use `{ _tag: "Global" }` for a global action. Choose the action and scope on the server.
Decode external input with `Authorization.Permission` before use; invalid guard arguments
are programming errors. Never take the actor or grants from client input or session claims.

`check(subjectId, permission)` returns `Effect.Effect<boolean, Authorization.AuthorizationUnavailable>`.
Only true succeeds; false fails with `PermissionDenied`. Store failures must fail with
`AuthorizationUnavailable`. Neither error permits the operation. This guard does not
verify sessions, store grants, assign roles or make the protected operation atomic.

## Local only

Run `pnpm --filter @effect-auth-ui/core check` from the workspace. Reference the package
with `workspace:*` locally or run `npm pack` in this directory. In a separate app, install
the resulting tarball alongside the public peer:

```sh
pnpm add ./effect-auth-ui-core-0.1.0-beta.1.tgz effect@4.2.1
```

Publication is disabled. Supply one shared copy of `effect@^4.2.1` from the host.

## Coordinating SQL writers

`@effect-auth-ui/core/TransactionGuard` provides the shared SQL lock used by the optional
Admin and Organizations adapters. In a transaction, run `yield* TransactionGuard.initialize(sql)`
at setup. Before reading privileges or changing active status in a write transaction,
require `yield* TransactionGuard.acquire(sql)` to return true; abort otherwise.
The table keeps its original name, `eau_admin_guard`, for compatibility.

Use `TransactionGuard.withSchemaLock(setup)` around application-owned schema
initialization when several PostgreSQL processes can start at once. It acquires
the same transaction-scoped advisory lock as the adapters before running `setup`.
Only initializers using the lock participate. On SQLite it runs `setup` unchanged.
This helper does not run migrations or protect later business writes.
