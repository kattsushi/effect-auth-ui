import * as Admin from "@effect-auth-ui/admin"
import * as Directory from "@effect-auth-ui/admin/Directory"
import * as AdminHttp from "../../../registry/server/admin/http.ts"
import * as AdminSessions from "../../../registry/server/admin/sessions.ts"
import * as Authorization from "@effect-auth-ui/core/Authorization"
import { expect, it } from "@effect/vitest"
import { Auth, AuthContract, Http, Sessions } from "@yielded/auth"
import { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"

const actor = SubjectId.make("actor")
const target = SubjectId.make("target")
const row = { subjectId: target, name: "Ada", email: "private", secret: true }
const requireSession = Effect.succeed({ subjectId: actor })
const authorization = Layer.succeed(Authorization.Service, {
  check: (id, permission) => Effect.succeed(id === actor && permission.action === "users.read"),
})
const directory = {
  userSchema: Directory.makeUserSchema({ name: Schema.String, email: Schema.String }),
  searchSchema: Directory.makeUserSchema({ name: Schema.String }),
  source: {
    search: () => Effect.succeed([row]),
    find: (id: SubjectId) => Effect.succeed(id === target ? row : null),
  },
}

it.effect("projects directory reads without session stores and rechecks the actor on reuse", () =>
  Effect.gen(function* () {
    let signedIn = true
    const users = Directory.make({
      ...directory,
      requireSession: Effect.suspend(() => (signedIn ? requireSession : Effect.fail("signed out"))),
    })
    expect(Object.keys(users).sort()).toStrictEqual(["getUser", "searchUsers"])
    const search = users.searchUsers("Ada").pipe(Effect.provide(authorization))
    expect(yield* search).toStrictEqual([{ subjectId: target, name: "Ada" }])
    signedIn = false
    expect(yield* Effect.flip(search)).toBe("signed out")
  }),
)

it.effect("checks live access before paging and only exposes projected summaries", () =>
  Effect.gen(function* () {
    let allowed = true
    let reads = 0
    const users = Directory.make({
      ...directory,
      requireSession,
      source: {
        ...directory.source,
        page: (input, limit) =>
          Effect.sync(() => {
            reads++
            expect(input.page).toBe(2)
            expect(limit).toBe(25)
            return { users: [row], total: 26, extra: true }
          }),
      },
    })
    if (!users.pageUsers) throw new Error("Missing page capability")
    const page = users
      .pageUsers({
        query: "Ada",
        page: 2,
        field: "name",
        match: "contains",
        status: "all",
        sort: "nameAsc",
      })
      .pipe(
        Effect.provideService(Authorization.Service, {
          check: (id, permission) =>
            Effect.succeed(
              allowed &&
                id === actor &&
                permission.scope._tag === "Global" &&
                permission.action === "users.read",
            ),
        }),
      )
    expect(yield* page).toStrictEqual({ users: [{ subjectId: target, name: "Ada" }], total: 26 })
    allowed = false
    expect(yield* Effect.flip(page)).toMatchObject({ _tag: "PermissionDenied" })
    expect(reads).toBe(1)
  }),
)

const origin = "https://example.test"
const contract = AuthContract.make("test", { claims: Schema.Struct({}), actions: () => ({}) })
const account = Auth.make(contract, { sessions: Sessions.stateful() })
const http = Http.make(account, { origin })
// Keep optional session-cache transport absent: Layer.mock proxies unknown symbol keys.
const accountLayer = Layer.effect(
  account,
  Effect.map(account, (api) => ({ ...api })),
).pipe(Layer.provide(Layer.mock(account, {})))
const runtime = Layer.merge(accountLayer, HttpServer.layerServices)
const request = (name: string, body: unknown, csrf = "1") =>
  new Request(`${origin}/auth/admin/${name}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "x-effect-auth-csrf": csrf },
    body: JSON.stringify(body),
  })

it("mounts protected directory reads only, omitting admin status without a lookup", async () => {
  const users = Directory.make({ ...directory, requireSession })
  const routes = AdminHttp.directoryRoutes(http, { users, authorization })
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    const body = { subjectId: target }
    expect((await handler(request("detail", body, "invalid"))).status).toBe(403)
    expect((await handler(request("detail", { ...body, actor }))).status).toBe(400)
    const response = await handler(request("detail", body))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toStrictEqual({
      user: { ...body, name: "Ada", email: "private" },
    })
    const missing = await handler(request("detail", { subjectId: actor }))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toStrictEqual({ error: "NotFound" })
    for (const name of ["page", "sessions", "revoke", "revokeAll", "grant", "remove"]) {
      expect((await handler(request(name, body))).status).toBe(404)
    }
  } finally {
    await dispose()
  }
})

it.effect("fails closed when a custom detail lookup returns another subject", () =>
  Effect.gen(function* () {
    const users = Directory.make({
      ...directory,
      requireSession,
      source: { ...directory.source, find: () => Effect.succeed(row) },
    })
    const failure = yield* users.getUser(actor).pipe(Effect.provide(authorization), Effect.flip)
    expect(failure).toBeInstanceOf(Directory.DirectoryUnavailable)
  }),
)

it("rejects a different directory subject before looking up administrator status", async () => {
  const users = Directory.make({
    ...directory,
    requireSession,
    source: { ...directory.source, find: () => Effect.succeed(row) },
  })
  let lookups = 0
  const routes = AdminHttp.directoryRoutes(http, {
    users,
    authorization,
    isGranted: () => {
      lookups++
      return Effect.succeed(true)
    },
  })
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    const response = await handler(request("detail", { subjectId: actor }))
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toStrictEqual({ error: "Unavailable" })
    expect(lookups).toBe(0)
    const valid = await handler(request("detail", { subjectId: target }))
    expect(valid.status).toBe(200)
    expect(await valid.json()).toStrictEqual({
      user: { subjectId: target, name: "Ada", email: "private" },
      admin: true,
    })
    expect(lookups).toBe(1)
  } finally {
    await dispose()
  }
})

const unavailable = () => Effect.fail(Sessions.SessionUnavailable.make({}))
const sessionSource: AdminSessions.SessionSource = {
  repository: { list: unavailable },
  persistence: { revoke: unavailable, revokeAll: unavailable },
  revision: () => Effect.fail(new Admin.DirectoryUnavailable()),
}

it("keeps the full panel contract including a real grant lookup", async () => {
  const users = Admin.make({
    ...directory,
    requireSession,
    source: { ...directory.source, ...AdminSessions.sessionSource(sessionSource) },
  })
  const roles = {
    authorization,
    isGranted: (id: SubjectId) => Effect.succeed(id === target),
    grant: () => Effect.void,
    revoke: () => Effect.void,
  }
  const routes = AdminHttp.routes(http, { users, roles })
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    const body = { subjectId: target }
    const response = await handler(request("detail", body))
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual({
      user: { ...body, name: "Ada", email: "private" },
      admin: true,
    })
    const search = await handler(request("search", { query: "Ada" }))
    expect(await search.json()).toStrictEqual({ users: [{ ...body, name: "Ada" }] })
    expect((await handler(request("sessions", body))).status).toBe(403)
    expect(await (await handler(request("grant", body))).json()).toStrictEqual({ ok: true })
  } finally {
    await dispose()
  }
})

it("mounts sessions and privileges independently of user reads", async () => {
  const sessions = AdminSessions.makeSessions(requireSession, sessionSource)
  const routes = Layer.merge(
    AdminHttp.sessionRoutes(http, { sessions, authorization }),
    AdminHttp.privilegeRoutes(http, {
      authorization,
      grant: () => Effect.fail({ _tag: "InactiveSubject" }),
      revoke: () => Effect.fail({ _tag: "LastAdministrator" }),
    }),
  )
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    const body = { subjectId: target }
    expect((await handler(request("detail", body))).status).toBe(404)
    for (const [name, status, error] of [
      ["sessions", 403, "PermissionDenied"],
      ["grant", 404, "NotFound"],
      ["remove", 409, "LastAdministrator"],
    ] as const) {
      expect((await handler(request(name, body, "invalid"))).status).toBe(403)
      const response = await handler(request(name, body))
      expect(response.status).toBe(status)
      expect(await response.json()).toStrictEqual({ error })
    }
  } finally {
    await dispose()
  }
})
