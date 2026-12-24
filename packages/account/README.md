# @effect-auth-ui/account

Install the `account` and `account-server` registry items for editable Yielded Auth
composition, profile defaults and email policy. Add `@effect-auth-ui/mutation-http`
for custom protected routes. The npm package supplies validation and outcome
mapping and requires only Effect.

## Share an account contract

Define your profile once in `src/contract.ts`. The installed `profile.ts` calls
`AuthContract.make` and declares the actions, request schemas and replay policies.
Keep the namespace stable across the browser and server.

```ts
import { makeProfile } from "./ui/auth/account/profile.ts"

export const account = makeProfile("my-app")
```

The default registration asks for a display name. Session claims contain the
display name and email. To change them independently, edit `fields` in the
installed profile or supply two structs:

```ts
import * as Schema from "effect/Schema"
import { makeProfile } from "./ui/auth/account/profile.ts"

export const account = makeProfile("my-app", {
  registration: Schema.Struct({ inviteCode: Schema.NonEmptyString }),
  claims: Schema.Struct({ team: Schema.String }),
})
```

Update the editable form and storage for your fields. Validate invites on the
server and load trusted fields using `account.Claims`; never copy submitted
fields into the session. Use synchronous schemas without service dependencies.
`Account.validate(schema)` returns a boolean predicate so `validRegistration`
and `validLogin` do not expose credential-bearing parse errors.

## Connect the account client

The installed `client.ts` calls Yielded’s `Client.make` and maps results with
`@effect-auth-ui/account/AccountClient`. Use the same profile as the server:

```ts
import * as Effect from "effect/Effect"
import { account } from "./contract.ts"
import { makeAccountClient } from "./ui/auth/account/client.ts"

const client = makeAccountClient(account, { baseUrl: window.location.origin })
const restore = Effect.gen(function* () {
  const operations = yield* client.operations
  return yield* operations.restore()
}).pipe(Effect.provide(client.layerFetch))
```

`restore` returns `Anonymous` or `Authenticated` with typed claims. A failed session
check stays in the Effect error channel: do not treat an outage as a signed-out user.
`register` takes the encoded `account.RegisterInput` and never signs in automatically.
`signIn` distinguishes verification from a confirmed session. `signOut` checks the
session again and distinguishes `StillSignedIn`, `SignOutUnconfirmed` and `SignedOut`.
Keep passwords out of UI state and read and clear them inside the submit command.

## Verify the existing sign-in address

The installed server composes `Sessions.stateful`, the password and address
strategies, and `Auth.make`. Use its verification Layer when a signed-in user
can confirm their existing email but cannot add or replace an address.

```ts
import { Http, Password } from "@yielded/auth"
import * as Layer from "effect/Layer"
import { makeAccountServer, verifyExistingEmail } from "./auth/account/server.ts"
import { account as profile } from "./contract.ts"

export const { account, sessions } = makeAccountServer(profile, {
  reset: Password.resetCode(),
})

export const verification = verifyExistingEmail(account.sessions, {
  policy: sessions.policy,
  email: (claims) => claims.email,
})

export const http = Http.make(account, { origin: "https://example.test" })
```

Use the default contract from the first example. Yielded requires reset configuration
for password management; the contract exposes no reset action. If your claims use
another field, select the trusted email from that field instead. Returning `undefined`
denies confirmation. Never select a value from the request body.

Once you have your Yielded persistence Layer `managed`, provide it to verification
and retain its other services for your HTTP layer:

```ts
const persistence = verification.pipe(Layer.provideMerge(managed))
```

Provide `persistence` alongside your own session claims, keys, password policy,
mail delivery and infrastructure. Mount `http.routes()` with `http.layer` in your
Effect router. The verification Layer checks the authenticated session and existing
identifier, then supplies evidence for the bound challenge. It does not create a
second session store, start a server, send mail or enable Admin or Organizations.

### Share a SQL database

Use the same Effect `SqlClient` Layer for Yielded persistence and any Admin or
Organizations adapters. The playground handlers accept either `{ origin, filename }`
for SQLite or `{ origin, database }` with a caller-provided Layer such as
`PgClient.layer(config)` from `@effect/sql-pg`. The account package needs no driver.

The playground bootstraps empty databases, not production migrations. Its PostgreSQL
layout uses `BOOLEAN` for managed flags and `BIGINT` for millisecond timestamps.
Creating missing tables does not convert existing columns or transfer SQLite data.

<details>
<summary>Run the optional PostgreSQL persistence tests from the workspace root</summary>

Use Bash with `initdb`, `pg_ctl` and `createdb` on `PATH`. Set
`EAU_TEST_PG_DRIVER_DIR` to the absolute directory of a separate installation
that resolves `@effect/sql-pg@4.2.2` and `effect@4.2.2`. No workspace install is
needed if the workspace is already provisioned. Run `pnpm build:demo` first if
package outputs are missing. With neither `EAU_TEST_PG_*` variable set, tests use SQLite.

```bash
(
  set -eu
  : "${EAU_TEST_PG_DRIVER_DIR:?Set the optional driver directory first}"
  export EAU_TEST_PG_DRIVER_DIR
  export NX_DAEMON=false NX_NO_CLOUD=true pnpm_config_verify_deps_before_run=error
  scratch=$(mktemp -d "${TMPDIR:-/tmp}/eau-sql-XXXXXXXX")
  echo "Disposable PostgreSQL directory: $scratch"
  export EAU_TEST_PG_SOCKET_DIR="$scratch"
  initdb -D "$scratch/data" -U parity -A trust --no-locale -E UTF8
  pg_ctl -D "$scratch/data" -l "$scratch/pg.log" -w start \
    -o "-k '$scratch' -p 55867 -c listen_addresses=''"
  trap 'pg_ctl -D "$scratch/data" -m fast -w stop' EXIT
  (cd packages/admin && node_modules/.bin/vitest run --config ../vitest.config.mjs --configLoader native test/Qadi.test.ts)
  (cd packages/organizations && node_modules/.bin/vitest run --config ../vitest.config.mjs --configLoader native test/{Qadi,Invitations,RoleEditor}.test.ts)
  (cd apps/playground && node_modules/.bin/vitest run --configLoader native test/{admin,organizations,server,verification}.test.ts)
)
```

The cluster accepts only local socket connections under the private directory.
Each test creates a separate synthetic database. Discard the printed directory
once the cluster has stopped. Never use an existing service or production data.

</details>

### Localize verification codes

Add `AccountServer.verificationRenderer()` to the layers you provide to Yielded.
It uses the request locale, handles Spanish verification codes, and delegates
other templates and untranslated messages to the current Yielded renderer.
To customize the copy, pass only the languages you want to change:

```ts
import * as AccountServer from "./auth/account/mail.ts"

const verificationMail = AccountServer.verificationRenderer({
  es: {
    subject: "Verifica tu correo",
    prefix: "Tu código es",
    footer: (minutes) => `Vence en ${minutes} min.`,
  },
})
```

The footer receives remaining minutes, never the code. The renderer returns
redacted text. Your application still provides `EmailDelivery.EmailDelivery`.

## Add a JSON mutation to your Effect router

`MutationHttp.post` builds ordinary `HttpRouter` routes. **Mutation protection is
not authentication.** Yielded checks the mutation origin and CSRF header, but the
operation still needs a live session and any permissions required by the feature.
Use the `account` and `http` from the server example above:

```ts
import * as MutationHttp from "./auth/account/mutation-http.ts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import { account, http } from "./server.js"

const post = MutationHttp.post(http, "/settings")
const preview = post("preview", Schema.Struct({ label: Schema.NonEmptyString }), ({ label }) =>
  Effect.gen(function* () {
    const auth = yield* account
    const session = yield* auth.requireSession
    return { displayName: session.claims.displayName, label }
  }),
)

const settings = HttpRouter.addAll([preview]).pipe(
  http.middleware,
  Layer.provide(MutationHttp.transportErrors),
)
export const routes = Layer.merge(http.routes(), settings).pipe(Layer.provide(http.layer))
```

Provide your application layers to `routes` as usual. Send a same-origin
`POST /settings/preview` with `Content-Type: application/json`, `x-effect-auth-csrf: 1`
and a body like `{"label":"My workspace"}`. The route rejects bodies over 64 KiB and
uses strict excess-property checking for declared fields. For a body that must
be exactly `{}`, use `Schema.Record(Schema.String, Schema.Never)`. In Effect
4.2.2, `Schema.Struct({})` accepts any non-nullish value. Return only JSON-safe public data.
Responses use `Cache-Control: no-store`.

Apply `transportErrors` outside `http.middleware` on feature routes only. It maps
400 and 413 responses to `400 InvalidRequest`, including failures before decoding.
Do not apply it to `http.routes()` or unrelated application routes.

The optional third argument to `post` maps feature errors to public codes, for
example `({ _tag }) => _tag === "NameTaken" ? { status: 409, error: "NameTaken" } : undefined`.
Only return allowlisted constants, never exception messages or request data.
Unmapped typed failures become `503 Unavailable`. Admin and Organizations keep
their own error codes, permission checks and persistence outside this module.

## Local only

Run `pnpm --filter @effect-auth-ui/account check` from the workspace. Reference the package
with `workspace:*` locally or run `npm pack` in this directory. In a separate app, install
the resulting tarball alongside Effect:

```sh
pnpm add ./effect-auth-ui-account-0.1.0-beta.1.tgz effect@4.2.2
```

Publication is disabled. The package requires `effect@^4.2.1`. The editable registry
files also require `@yielded/auth@0.1.0-beta.50` (exact beta).
