import { expect, it } from "@effect/vitest"
import * as Admin from "@effect-auth-ui/admin"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import { SubjectId } from "@yielded/auth/Schema"
import * as Sessions from "@yielded/auth/Sessions"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { sessionSource } from "../../../registry/server/admin/sessions.ts"

const actor = SubjectId.make("admin")
const target = SubjectId.make("member")
const sessionId = Sessions.SessionId.make("first")
const user = {
  subjectId: target,
  displayName: "Member",
  email: "member@example.test",
  status: "active",
  revision: "private",
}
const unexpected = (): never => {
  throw new Error("Unexpected store access")
}
const source = {
  search: unexpected,
  find: unexpected,
  ...sessionSource({
    revision: unexpected,
    repository: { list: unexpected },
    persistence: { revoke: unexpected, revokeAll: unexpected },
  }),
} satisfies Admin.Source

it.effect("checks the actor and exact global action before any read or mutation", () =>
  Effect.gen(function* () {
    const api = Admin.make(Effect.succeed({ subjectId: actor }), source)
    const actions: Array<string> = []
    const denied = Effect.provideService(Authorization.Service, {
      check: (id, permission) => {
        expect(id).toBe(actor)
        expect(permission.scope).toStrictEqual({ _tag: "Global" })
        actions.push(permission.action)
        return Effect.succeed(false)
      },
    })
    const requests = [
      api.searchUsers("member"),
      api.getUser(target),
      api.listSessions(target),
      api.revokeSession(target, sessionId),
      api.revokeAllSessions(target),
    ]
    for (const request of requests) {
      const result = yield* Effect.flip(denied(request))
      expect(result._tag).toBe("PermissionDenied")
    }
    expect(actions).toStrictEqual([
      "users.read",
      "users.read",
      "sessions.read",
      "sessions.revoke",
      "sessions.revokeAll",
    ])
  }),
)

it.effect("rechecks a required session and projects only public member fields", () =>
  Effect.gen(function* () {
    let active = true
    const api = Admin.make(
      Effect.suspend(() =>
        active ? Effect.succeed({ subjectId: actor }) : Effect.fail("signed out" as const),
      ),
      {
        ...source,
        find: (id) => {
          expect(id).toBe(target)
          return Effect.succeed(user)
        },
        search: (query, limit) => {
          expect(query).toBe("member")
          expect(limit).toBe(25)
          return Effect.succeed([user])
        },
      },
    )
    const allow = Effect.provideService(Authorization.Service, {
      check: () => Effect.succeed(true),
    })
    const expected = {
      subjectId: target,
      displayName: "Member",
      email: "member@example.test",
      status: "active",
    }
    const request = allow(api.getUser(target))
    expect(yield* request).toStrictEqual(expected)
    expect(yield* allow(api.searchUsers("member"))).toStrictEqual([expected])
    active = false
    expect(yield* Effect.flip(request)).toBe("signed out")
  }),
)

it.effect("forwards only the target, cursor and server-side revision to stateful services", () =>
  Effect.gen(function* () {
    const revision = Sessions.SecurityRevision.make("current")
    const outage = Sessions.SessionUnavailable.make({})
    const sessions = sessionSource({
      revision: (id) => {
        expect(id).toBe(target)
        return Effect.succeed(revision)
      },
      repository: {
        list: ({ subjectId, cursor, limit }) => {
          expect(subjectId).toBe(target)
          expect(cursor).toBe("second")
          expect(limit).toBe(25)
          return Effect.succeed({ sessions: [], nextCursor: "third" })
        },
      },
      persistence: {
        revoke: (input) => {
          expect(input).toStrictEqual({ subjectId: target, sessionId })
          return Effect.fail(outage)
        },
        revokeAll: (input) => {
          expect(input).toStrictEqual({ subjectId: target, expectedSecurityRevision: revision })
          return Effect.fail(outage)
        },
      },
    })
    const allow = Effect.provideService(Authorization.Service, {
      check: () => Effect.succeed(true),
    })
    const api = Admin.make(requireSession, { ...source, ...sessions })
    expect(yield* allow(api.listSessions(target, "second"))).toStrictEqual({
      sessions: [],
      nextCursor: "third",
    })
    expect(yield* Effect.flip(allow(api.revokeSession(target, sessionId)))).toBe(outage)
    expect(yield* Effect.flip(allow(api.revokeAllSessions(target)))).toBe(outage)
  }),
)

it.effect("projects a provider-neutral session page without leaking private fields", () =>
  Effect.gen(function* () {
    const api = Admin.makeSessions(requireSession, {
      list: ({ subjectId, now, limit, cursor }) => {
        expect({ subjectId, limit, cursor }).toStrictEqual({
          subjectId: target,
          limit: 25,
          cursor: undefined,
        })
        const session = { sessionId, issuedAt: now, expiresAt: now, absoluteExpiresAt: now }
        return Effect.succeed({ sessions: [{ ...session, private: true }] })
      },
      revoke: unexpected,
      revokeAll: unexpected,
    })
    const page = yield* allow(api.listSessions(target))
    const now = page.sessions[0]?.issuedAt
    expect(now).toBeDefined()
    expect(page).toStrictEqual({
      sessions: [{ sessionId, issuedAt: now, expiresAt: now, absoluteExpiresAt: now }],
    })
  }),
)

const requireSession = Effect.succeed({ subjectId: actor })
const allow = Effect.provideService(Authorization.Service, { check: () => Effect.succeed(true) })

it.effect("custom fields are validated and projected separately for list and detail", () =>
  Effect.gen(function* () {
    const row = {
      subjectId: target,
      username: "Ada",
      newsletter: false,
      profile: { bio: "Writer", internal: true },
      revision: "hidden",
    }
    const summary = Admin.makeUserSchema({ username: Schema.String })
    const detail = Admin.makeUserSchema({
      username: Schema.String,
      newsletter: Schema.Boolean,
      department: Schema.optionalKey(Schema.String),
      profile: Schema.Struct({ bio: Schema.String }),
    })
    const api = Admin.make({
      requireSession,
      userSchema: detail,
      searchSchema: summary,
      source: { ...source, search: () => Effect.succeed([row]), find: () => Effect.succeed(row) },
    })
    expect(yield* allow(api.searchUsers("Ada"))).toStrictEqual([
      { subjectId: target, username: "Ada" },
    ])
    expect(yield* allow(api.getUser(target))).toStrictEqual({
      subjectId: target,
      username: "Ada",
      newsletter: false,
      profile: { bio: "Writer" },
    })
  }),
)

it.effect("a shared custom schema supports decoded dates and absent users", () =>
  Effect.gen(function* () {
    const row = { subjectId: target, birthDate: new Date("2000-01-01"), revision: "hidden" }
    const api = Admin.make({
      requireSession,
      userSchema: Admin.makeUserSchema({ birthDate: Schema.DateFromString }),
      source: {
        ...source,
        search: () => Effect.succeed([row]),
        find: (id) => Effect.succeed(id === target ? row : null),
      },
    })
    const expected = { subjectId: target, birthDate: row.birthDate }
    expect(yield* allow(api.getUser(target))).toStrictEqual(expected)
    expect(yield* allow(api.searchUsers(""))).toStrictEqual([expected])
    expect(yield* allow(api.getUser(actor))).toBe(null)
  }),
)

it.effect("invalid directory values fail without returning partial results or raw data", () =>
  Effect.gen(function* () {
    const row = { subjectId: target, username: "" }
    const api = Admin.make({
      requireSession,
      userSchema: Admin.makeUserSchema({ username: Schema.NonEmptyString }),
      source: {
        ...source,
        search: () => Effect.succeed([{ ...row, username: "ok" }, row]),
        find: () => Effect.succeed(row),
      },
    })
    expect(yield* Effect.flip(allow(api.searchUsers("")))).toStrictEqual(
      new Admin.DirectoryUnavailable(),
    )
    expect(yield* Effect.flip(allow(api.getUser(target)))).toStrictEqual(
      new Admin.DirectoryUnavailable(),
    )
  }),
)
