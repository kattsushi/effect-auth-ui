import { organizationPolicy } from "../../../registry/server/organizations/membership.ts"
import { Organization } from "@effect-auth-ui/organizations"
import * as HttpMembership from "../../../registry/server/organizations/http-membership.ts"
import * as Membership from "@effect-auth-ui/organizations/Membership"
import * as OrganizationsHttp from "../../../registry/server/organizations/http.ts"
import * as Operations from "@effect-auth-ui/organizations/Operations"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { expect, it } from "@effect/vitest"
import { Auth, AuthContract, Http, Sessions } from "@yielded/auth"
import { SubjectId } from "@yielded/auth/Schema"
import { SessionId } from "@yielded/auth/Sessions"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"

const origin = "https://example.test"
const contract = AuthContract.make("test", { claims: Schema.Struct({}), actions: () => ({}) })
const account = Auth.make(contract, { sessions: Sessions.stateful() })
const http = Http.make(account, { origin })
const accountLayer = Layer.effect(
  account,
  Effect.map(account, (api) => ({ ...api })),
).pipe(Layer.provide(Layer.mock(account, {})))
const runtime = Layer.mergeAll(
  accountLayer,
  HttpServer.layerServices,
  SqliteClient.layer({ filename: ":memory:" }),
)
const identity = {
  ...organizationPolicy,
  requireSession: Effect.succeed({
    subjectId: SubjectId.make("owner"),
    sessionId: SessionId.make("session"),
  }),
  isActive: () => Effect.succeed(true),
}
const request = (name: string, body: unknown = {}, csrf = "1") =>
  new Request(`${origin}/auth/organizations/${name}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "x-effect-auth-csrf": csrf },
    body: JSON.stringify(body),
  })

it("protects membership without installing invitation, search or editor routes", async () => {
  const routes = Layer.unwrap(
    Effect.gen(function* () {
      yield* Membership.initialize
      const organizations = yield* Membership.make(identity)
      return HttpMembership.routes(http, { organizations })
    }),
  )
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    expect((await handler(request("create", { name: "Team" }, "bad"))).status).toBe(403)
    expect((await handler(request("create", { name: "Team", subjectId: "other" }))).status).toBe(
      400,
    )
    const list = await handler(request("list"))
    expect(list.status).toBe(200)
    expect(list.headers.get("cache-control")).toBe("no-store")
    expect(await list.json()).toEqual({ organizations: [], current: null })
    for (const path of ["inbox", "invite", "search", "roleCatalog"]) {
      expect((await handler(request(path))).status).toBe(404)
    }
  } finally {
    await dispose()
  }
})

it("keeps the legacy protected composition and optional groups", async () => {
  const routes = Layer.unwrap(
    Effect.gen(function* () {
      yield* Operations.initialize
      yield* Operations.initializeRoleEditor
      const session = { ...identity, verifiedEmail: () => Effect.succeed(null) }
      const organizations = yield* Operations.make({
        ...session,
        roleEditor: { actions: ["read"] },
      })
      return OrganizationsHttp.routes(http, {
        organizations,
        identity: session,
        notify: () => Effect.succeed("accepted"),
        roleEditor: true,
        globalSearch: true,
      })
    }),
  )
  const { handler, dispose } = HttpRouter.toWebHandler(routes.pipe(Layer.provide(runtime)), {
    disableLogger: true,
  })
  try {
    for (const path of ["list", "inbox", "search", "roleCatalog"]) {
      expect((await handler(request(path, {}, "bad"))).status).toBe(403)
    }
    expect(await (await handler(request("inbox"))).json()).toEqual({
      verified: false,
      invitations: [],
    })
    expect((await handler(request("search", { query: "Team" }))).status).toBe(403)
    const created = await handler(request("create", { name: "Team" }))
    expect(created.status).toBe(200)
    const { organizationId } = Schema.decodeUnknownSync(Organization)(await created.json())
    expect((await handler(request("roleCatalog", { organizationId }))).status).toBe(200)
  } finally {
    await dispose()
  }
})
