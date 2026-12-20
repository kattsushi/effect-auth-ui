import { randomBytes, randomUUID } from "node:crypto"
import * as TransactionGuard from "@effect-auth-ui/core/TransactionGuard"
import * as AccountServer from "../../../../registry/server/account/mail.ts"
import { SqliteClient } from "@effect/sql-sqlite-node"
import {
  Auth,
  EmailDelivery,
  Proofs,
  Http,
  Password,
  Schema as AuthSchema,
  WebCrypto,
} from "@yielded/auth"
import * as PasswordScrypt from "@yielded/auth/PasswordScrypt"
import { AuthPersistence } from "@yielded/auth-persistence"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Kdf from "effect/crypto/Kdf"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as SqlClient from "effect/sql/SqlClient"
import type * as SqlError from "effect/sql/SqlError"
import {
  makeAccountServer,
  verifyExistingEmail,
} from "../../../../registry/server/account/server.ts"
import { Claims, profile } from "../contract/account.ts"

const { account, sessions } = makeAccountServer(profile, {
  // Management requires reset configuration. No reset action is public.
  reset: Password.resetLink({ url: "https://localhost/disabled" }),
})
export { account }

const store = AuthPersistence.make(account)
const members = AuthPersistence.table({
  name: "members",
  columns: {
    id: { name: "id", type: "text" },
    status: { name: "status", type: "text" },
    revision: { name: "revision", type: "text" },
    displayName: { name: "displayName", type: "text" },
    email: { name: "email", type: "text" },
    createdAt: { name: "createdAt", type: "integer", nullable: true },
  },
  unique: [["id"]],
})
const layout = store.managed({
  prefix: "auth",
  subjects: {
    table: members,
    id: "id",
    status: "status",
    activeValue: "active",
    securityRevision: "revision",
    idCodec: AuthSchema.SubjectId,
    requirements: () =>
      Effect.succeed({
        alternatives: [
          {
            factors: ["knowledge"],
            minimumCredentials: 1,
            userVerified: false,
            phishingResistant: false,
          },
        ],
        maximumAgeMillis: 300_000,
      }),
  },
})

// Bootstrap the disposable local database from Yielded's managed SQL metadata.
export const initialize = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const table of [members, ...Record.values(layout.schema)]) {
      const columns = Array.map(Record.values(table.columns), ({ options }) => {
        const type =
          options.type === "text"
            ? "TEXT"
            : sql.onDialectOrElse({
                pg: () => (options.type === "boolean" ? "BOOLEAN" : "BIGINT"),
                orElse: () => "INTEGER",
              })
        return sql`${sql(options.name)} ${sql.literal(type + (options.nullable ? "" : " NOT NULL"))}`
      })
      const names = (keys: ReadonlyArray<string>) =>
        sql.csv(
          Array.map(keys, (key) => {
            const column = table.columns[key]
            if (!column) throw new Error("Missing managed column")
            return sql`${sql(column.options.name)}`
          }),
        )
      const keys = Array.map(table.unique, (unique) => sql`UNIQUE (${names(unique)})`)
      yield* sql`CREATE TABLE IF NOT EXISTS ${sql(table.name)} (${sql.csv([...columns, ...keys])})`
      for (const [i, index] of table.indexes.entries()) {
        yield* sql`CREATE INDEX IF NOT EXISTS ${sql(table.name + "_idx_" + i)} ON ${sql(table.name)} (${names(index)})`
      }
    }
    // Upgrade older local databases without assigning dates to existing accounts.
    yield* sql.onDialectOrElse({
      pg: () => sql`ALTER TABLE members ADD COLUMN IF NOT EXISTS "createdAt" BIGINT`,
      orElse: () =>
        Effect.gen(function* () {
          const columns =
            yield* sql`SELECT 1 FROM pragma_table_info('members') WHERE name = 'createdAt'`
          if (!columns.length) yield* sql`ALTER TABLE members ADD COLUMN "createdAt" INTEGER`
        }),
    })
  }).pipe(TransactionGuard.withSchemaLock),
)

export const verifiedEmail = Effect.fn("verifiedEmail")(function* (
  subjectId: AuthSchema.SubjectId,
) {
  const sql = yield* SqlClient.SqlClient
  const identifiers = layout.schema.identifiers
  const column = (key: string) => {
    const field = identifiers.columns[key]
    if (!field) throw new Error("Missing managed column")
    return sql`i.${sql(field.options.name)}`
  }
  const rows =
    yield* sql`SELECT m.email FROM ${sql(identifiers.name)} i JOIN members m ON m.id = ${column("subjectId")} AND m.email = ${column("value")}
    WHERE m.status = 'active' AND m.id = ${subjectId} AND ${column("namespace")} = 'email' AND ${column("active")} = TRUE AND ${column("verifiedAt")} IS NOT NULL`
  if (rows.length !== 1) return null
  return yield* Schema.decodeUnknownEffect(AuthSchema.Email)(rows[0]?.["email"])
})

const managed = store.layer.pipe(
  Layer.provide(store.Config.layer(layout)),
  Layer.provide(
    Layer.succeed(store.Provisioning, {
      password: {
        values: ({ identifier, registration }) =>
          Effect.map(Clock.currentTimeMillis, (createdAt) => ({
            id: randomUUID(),
            createdAt,
            revision: randomUUID(),
            status: "active",
            email: identifier.value,
            displayName: registration.displayName,
          })),
      },
    }),
  ),
)

export const persistence = verifyExistingEmail(account.sessions, {
  policy: sessions.policy,
  email: (claims) => claims.email,
}).pipe(Layer.provideMerge(managed))

export const claims = Layer.effect(
  account.strategies.password.SessionClaims,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return {
      resolve: ({ subjectId }) =>
        sql`SELECT email, "displayName" FROM members WHERE id = ${subjectId} AND status = 'active'`.pipe(
          Effect.flatMap((rows) => Schema.decodeUnknownEffect(Claims)(rows[0])),
          Effect.mapError(() => Password.PasswordUnavailable.make({})),
        ),
    }
  }),
)

const keyring = () => ({
  activeKeyId: "local",
  keys: [{ id: "local", material: Redacted.make(randomBytes(32).toString("base64url")) }],
})
export const makePolicy = (
  delivery: EmailDelivery.EmailDelivery["Service"] = {
    send: () => Effect.fail(EmailDelivery.EmailNotAccepted.make({})),
  },
  verificationMessages?: AccountServer.VerificationMessages,
) =>
  Layer.mergeAll(
    AccountServer.verificationRenderer(verificationMessages),
    Auth.RequestBindingConfig.layer({ lifetimeMillis: 600_000, generation: 1, keyring: keyring() }),
    Proofs.ProofKeys.layer(keyring()),
    Layer.succeed(
      Proofs.ProofRequestContext,
      Effect.succeed({ networkKey: Redacted.make("local-playground") }),
    ),
    Password.PasswordHashing.layer(Password.defaultScryptPasswordHashingConfig).pipe(
      Layer.provide([PasswordScrypt.layer, Password.KdfAdmission.layer(), Kdf.layerWebCrypto]),
    ),
    // Small offline screen for this playground, in addition to Yielded's 15-character minimum.
    Layer.succeed(Password.CompromisedPasswords, {
      check: (password, context) => {
        const value = String.toLowerCase(String.trim(Redacted.value(password)))
        if (
          context.accountName &&
          String.includes(value, String.toLowerCase(context.accountName))
        ) {
          return Effect.succeed({ _tag: "Rejected", reason: "contextual" })
        }
        return Effect.succeed(
          value === "" || /^(password|qwerty|1234567890|letmein|playground|.)\1*$/u.test(value)
            ? { _tag: "Rejected", reason: "common" }
            : { _tag: "Allowed" },
        )
      },
    }),
    Layer.succeed(EmailDelivery.EmailDelivery, delivery),
    Layer.succeed(Password.PasswordActionEvidence, {
      verify: () => Effect.fail(Password.PasswordActionRequired.make({})),
    }),
  )

export const policy = makePolicy()

type DatabaseOptions =
  | { filename: string; database?: never }
  | { database: Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>; filename?: never }

export type ServerOptions = DatabaseOptions & {
  origin: string
  delivery?: EmailDelivery.EmailDelivery["Service"]
  verificationMessages?: AccountServer.VerificationMessages
}

export const databaseLayer = (options: DatabaseOptions) =>
  options.database !== undefined
    ? options.database
    : SqliteClient.layer({ filename: options.filename })

export function createAuthHandler(options: ServerOptions) {
  const { origin, delivery, verificationMessages } = options
  const routes = Http.layer(account, { origin }).pipe(
    Layer.provide([persistence, claims, makePolicy(delivery, verificationMessages), initialize]),
    Layer.provide([databaseLayer(options), WebCrypto.layer, HttpServer.layerServices]),
  )
  const { handler, dispose } = HttpRouter.toWebHandler(routes, { disableLogger: true })
  return { fetch: (request: Request): Promise<Response> => handler(request), close: dispose }
}
