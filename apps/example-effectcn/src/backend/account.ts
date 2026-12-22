import { randomBytes, randomUUID } from "node:crypto"
import * as AccountServer from "../auth/account/mail.ts"
import { Auth, EmailDelivery, Password, Proofs, Schema as AuthSchema } from "@yielded/auth"
import * as PasswordScrypt from "@yielded/auth/PasswordScrypt"
import { AuthPersistence } from "@yielded/auth-persistence"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Kdf from "effect/crypto/Kdf"
import * as SqlClient from "effect/sql/SqlClient"
import { verifyExistingEmail } from "../auth/account/server.ts"
import { profile } from "../profile.ts"
import { account, sessions } from "./server.ts"

const { Claims } = profile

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
const initialize = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const table of [members, ...Record.values(layout.schema)]) {
      const columns = Array.map(Record.values(table.columns), ({ options }) => {
        const type = options.type === "text" ? "TEXT" : "INTEGER"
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
    const columns = yield* sql`SELECT 1 FROM pragma_table_info('members') WHERE name = 'createdAt'`
    if (!columns.length) yield* sql`ALTER TABLE members ADD COLUMN "createdAt" INTEGER`
  }),
)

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

const persistence = verifyExistingEmail(account.sessions, {
  policy: sessions.policy,
  email: (claims) => claims.email,
}).pipe(Layer.provideMerge(managed))

const claims = Layer.effect(
  account.strategies.password.SessionClaims,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return {
      resolve: ({ subjectId }) =>
        sql`SELECT email, displayName FROM members WHERE id = ${subjectId} AND status = 'active'`.pipe(
          Effect.flatMap((rows) => Schema.decodeUnknownEffect(Claims)(rows[0])),
          Effect.mapError(() => Password.PasswordUnavailable.make({})),
        ),
    }
  }),
)

// Resolve only the active identifier matching the application's own member record.
export const verifiedEmail = Effect.fn("verifiedEmail")(function* (id: AuthSchema.SubjectId) {
  const sql = yield* SqlClient.SqlClient
  const { name, columns } = layout.schema.identifiers
  const field = (key: string) => {
    const column = columns[key]
    if (!column) throw new Error("Missing managed identifier column")
    return sql`i.${sql(column.options.name)}`
  }
  const rows = yield* sql`SELECT m.email FROM members m JOIN ${sql(name)} i
    ON ${field("subjectId")} = m.id AND ${field("value")} = m.email
    WHERE m.id = ${id} AND m.status = 'active' AND ${field("namespace")} = 'email'
      AND ${field("active")} = 1 AND ${field("verifiedAt")} IS NOT NULL`
  if (rows.length !== 1) return null
  return yield* Schema.decodeUnknownEffect(AuthSchema.Email)(rows[0]?.["email"])
})

export interface AccountKeys {
  readonly binding: Redacted.Redacted<string>
  readonly proof: Redacted.Redacted<string>
}

const keyring = (material = Redacted.make(randomBytes(32).toString("base64url"))) => ({
  activeKeyId: "local",
  keys: [{ id: "local", material }],
})

// A small offline demo policy, in addition to Yielded’s password requirements.
const screening = Layer.succeed(Password.CompromisedPasswords, {
  check: (password, { accountName }) => {
    const normalized = Redacted.value(password).trim().toLowerCase()
    if (accountName && normalized.includes(accountName.toLowerCase())) {
      return Effect.succeed({ _tag: "Rejected", reason: "contextual" })
    }
    if (!normalized || /^(password|qwerty|1234567890|letmein|playground|.)\1*$/u.test(normalized)) {
      return Effect.succeed({ _tag: "Rejected", reason: "common" })
    }
    return Effect.succeed({ _tag: "Allowed" })
  },
})

export const accountServices = (
  delivery: EmailDelivery.EmailDelivery["Service"],
  keys?: AccountKeys,
) =>
  Layer.mergeAll(
    initialize,
    persistence,
    claims,
    screening,
    Layer.succeed(EmailDelivery.EmailDelivery, delivery),
    AccountServer.verificationRenderer(),
    Auth.RequestBindingConfig.layer({
      lifetimeMillis: 600_000,
      generation: 1,
      keyring: keyring(keys?.binding),
    }),
    Proofs.ProofKeys.layer(keyring(keys?.proof)),
    Layer.succeed(
      Proofs.ProofRequestContext,
      Effect.succeed({ networkKey: Redacted.make("local-example") }),
    ),
    Password.PasswordHashing.layer(Password.defaultScryptPasswordHashingConfig).pipe(
      Layer.provide([PasswordScrypt.layer, Password.KdfAdmission.layer(), Kdf.layerWebCrypto]),
    ),
    Layer.succeed(Password.PasswordActionEvidence, {
      verify: () => Effect.fail(Password.PasswordActionRequired.make({})),
    }),
  )
