import { seedAdmin, testDatabase } from "./database.ts"
import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "@effect/vitest"
import * as Schema from "effect/Schema"
import * as EffectString from "effect/String"
import { AuthApi } from "../src/contract/account.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

it("isolates organization selection across live Yielded sessions and preserves it on creation", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "org-http-"))
  const origin = "https://localhost:4173"
  const database = testDatabase(join(dir.path, "test.sqlite"))
  const open = () =>
    createCombinedHandler({
      origin,
      database,
      manageOrganizationRoles: true,
      roleEditor: { actions: ["reports.read", "reports.export", "members.manage"] },
      organizationOptions: { allowSlug: true },
    })
  let server = open()
  const post = (path: string, body: unknown, cookie = "", headers = {}) =>
    server.fetch(
      new Request(origin + path, {
        method: "POST",
        headers: {
          origin,
          cookie,
          "content-type": "application/json",
          "x-effect-auth-csrf": "1",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    )
  async function call(
    cookie: string,
    action: string,
    body: unknown = {},
    status = 200,
    headers = {},
  ) {
    const response = await post("/auth/organizations/" + action, body, cookie, headers)
    expect(response.status).toBe(status)
    expect(response.headers.get("cache-control")).toContain("no-store")
    const json: unknown = await response.json()
    return json
  }
  async function register(displayName: string) {
    const email = displayName + "@example.test"
    const password = crypto.randomUUID()
    const result = await post(AuthApi.actions.register.route.path, {
      payload: {
        requestId: crypto.randomUUID(),
        registration: { displayName },
        email,
        newPassword: password,
      },
    })
    expect(await result.json()).toMatchObject({ _tag: "Success" })
    return async () => {
      const response = await post(AuthApi.actions.passwordSignIn.route.path, {
        payload: { email, password },
      })
      expect(response.status).toBe(200)
      const cookie = EffectString.split(response.headers.get("set-cookie") ?? "", ";")[0]
      if (!cookie) throw new Error("No session issued")
      return cookie
    }
  }
  try {
    await call("", "list", {}, 401)
    await call("", "search", { query: "Studio" }, 401)
    const login = await register("alice")
    const first = await login(),
      second = await login(),
      other = await (await register("bob"))()
    const initial = { organizations: [], current: null }
    expect(await call(first, "list")).toEqual(initial)
    const input = { name: "Studio" }
    await call(first, "create", { ...input, subjectId: "other" }, 400)
    await call(first, "create", input, 403, { origin: "https://other.test" })
    await call(first, "create", input, 403, { "x-effect-auth-csrf": "" })
    expect(await call(first, "list")).toEqual(initial)
    const decode = Schema.decodeUnknownSync(
      Schema.Struct({
        organizationId: Schema.NonEmptyString,
        name: Schema.String,
        slug: Schema.optionalKey(Schema.String),
      }),
    )
    const a = decode(await call(first, "create", input))
    const target = { organizationId: a.organizationId }
    expect(await call(first, "list")).toEqual({ organizations: [a], current: null })
    await call(first, "select", target)
    const b = decode(await call(first, "create", { ...input, slug: "studio-two" }))
    expect(b.slug).toBe("studio-two")
    expect(b.organizationId).not.toBe(a.organizationId)
    expect(b.name).toBe(a.name)
    expect(await call(first, "list")).toMatchObject({ current: a })
    expect(await call(second, "list")).toMatchObject({ current: null })
    await call(second, "select", { organizationId: b.organizationId })
    expect(await call(first, "list")).toMatchObject({ current: a })
    expect(await call(other, "list")).toEqual(initial)
    await call(other, "select", target, 404)
    await call(other, "members", target, 403)
    await call(first, "search", { query: "Studio" }, 403)
    const catalog = (cookie: string, scope = target) =>
      call(cookie, "roleCatalog", scope).then(
        Schema.decodeUnknownSync(
          Schema.Struct({
            revision: Schema.NonEmptyString,
            roles: Schema.Array(
              Schema.Struct({
                id: Schema.String,
                editable: Schema.Boolean,
                effective: Schema.Array(Schema.String),
              }),
            ),
          }),
        ),
      )
    await call("", "roleCatalog", target, 401)
    await call(other, "roleCatalog", target, 403)
    await call(first, "roleCatalog", { ...target, isOwner: true }, 400)
    const before = await catalog(first)
    expect(before.roles.every((role) => !role.editable)).toBe(true)
    const role = { id: "reporter", actions: ["reports.read"], inherits: [] }
    const create = { ...target, change: { kind: "create", role }, revision: before.revision }
    const readPreview = Schema.decodeUnknownSync(
      Schema.Struct({
        confirmation: Schema.NonEmptyString,
        members: Schema.Int,
        invitations: Schema.Int,
      }),
    )
    await call(
      first,
      "previewRole",
      { ...create, change: { kind: "create", role: { ...role, isOwner: true } } },
      400,
    )
    await call(
      first,
      "previewRole",
      { ...create, change: { kind: "create", role: { ...role, actions: ["admins.manage"] } } },
      400,
    )
    const preview = readPreview(await call(first, "previewRole", create))
    expect(preview).toMatchObject({ members: 0, invitations: 0 })
    const confirmed = { ...create, confirmation: preview.confirmation }
    await call(first, "applyRole", create, 400)
    await call(first, "applyRole", confirmed, 403, { "x-effect-auth-csrf": "" })
    await call(other, "applyRole", confirmed, 403)
    await call(first, "applyRole", { ...create, confirmation: "unrelated" }, 409)
    expect(await catalog(first)).toEqual(before)
    expect(await call(first, "applyRole", confirmed)).toEqual({ ok: true })
    await call(first, "applyRole", confirmed, 409)
    expect((await catalog(first)).roles).toContainEqual({
      id: "reporter",
      editable: true,
      effective: ["reports.read"],
    })
    expect((await catalog(first, { organizationId: b.organizationId })).roles).toEqual(before.roles)
    expect(await call(first, "roles", target)).toMatchObject({
      roles: expect.arrayContaining(["reporter"]),
    })
    const members = await call(first, "members", target)
    expect(members).toEqual({
      members: [
        {
          subjectId: expect.any(String),
          name: "alice",
          email: "alice@example.test",
          isOwner: true,
          roles: [],
        },
      ],
    })
    const {
      members: [owner],
    } = Schema.decodeUnknownSync(
      Schema.Struct({ members: Schema.Tuple([Schema.Struct({ subjectId: Schema.String })]) }),
    )(members)
    await call(first, "remove", { ...target, ...owner }, 409)
    await call(first, "setOwner", { ...target, ...owner, isOwner: false }, 409)
    for (const roles of [["owner"], ["member", "member"], ["unknown"]]) {
      await call(first, "changeRoles", { ...target, ...owner, roles }, 400)
    }
    await call(
      first,
      "changeRoles",
      { ...target, ...owner, roles: ["member"], isOwner: false },
      400,
    )
    expect(await call(first, "members", target)).toEqual(members)
    await call(first, "changeRoles", { ...target, ...owner, roles: ["member", "admin"] })
    expect(await call(first, "members", target)).toEqual({
      members: [
        {
          ...owner,
          name: "alice",
          email: "alice@example.test",
          isOwner: true,
          roles: expect.arrayContaining(["member", "admin"]),
        },
      ],
    })
    // Only the test fixture bootstraps global authority. Subsequent changes use the public API.
    await seedAdmin(database, "alice@example.test")
    const result = await post("/auth/admin/search", { query: "bob@example.test" }, first)
    expect(result.status).toBe(200)
    const {
      users: [targetUser],
    } = Schema.decodeUnknownSync(
      Schema.Struct({ users: Schema.Tuple([Schema.Struct({ subjectId: Schema.String })]) }),
    )(await result.json())
    expect((await post("/auth/admin/grant", targetUser, first)).status).toBe(200)
    expect(await call(first, "search", { query: b.organizationId })).toEqual({ organizations: [b] })
    expect(await call(first, "list")).toMatchObject({ current: a })
    const query = { query: "stuD" }
    expect(await call(other, "search", query)).toEqual({
      organizations: [a, b].sort((left, right) =>
        left.organizationId.localeCompare(right.organizationId),
      ),
    })
    expect(await call(other, "search", { query: a.organizationId })).toEqual({ organizations: [a] })
    expect(await call(other, "search", { query: "%" })).toEqual({ organizations: [] })
    await call(other, "search", { query: "  " }, 400)
    await call(other, "search", { ...query, subjectId: owner.subjectId }, 400)
    await call(other, "search", query, 403, { "x-effect-auth-csrf": "" })
    expect(await call(other, "list")).toEqual(initial)
    const currentCatalog = await catalog(other)
    const update = {
      ...target,
      revision: currentCatalog.revision,
      change: { kind: "update", role: { ...role, actions: ["reports.export"] } },
    }
    const impact = readPreview(await call(other, "previewRole", update))
    expect(
      await call(other, "applyRole", { ...update, confirmation: impact.confirmation }),
    ).toEqual({ ok: true })
    const changed = await catalog(first)
    expect(changed.roles).toContainEqual({
      id: "reporter",
      editable: true,
      effective: ["reports.export"],
    })
    const remove = {
      ...target,
      revision: changed.revision,
      change: { kind: "delete", id: role.id },
    }
    const deletion = readPreview(await call(other, "previewRole", remove))
    await call(other, "members", target)
    await call(other, "changeRoles", { ...target, ...owner, roles: ["member"] })
    await call(other, "select", target, 404)
    expect(await call(other, "list")).toEqual(initial)
    expect((await post("/auth/admin/remove", targetUser, first)).status).toBe(200)
    await call(other, "search", query, 403)
    await call(other, "applyRole", { ...remove, confirmation: deletion.confirmation }, 403)
    expect(await catalog(first)).toEqual(changed)
    await call(other, "members", target, 403)
    await call(other, "changeRoles", { ...target, ...owner, roles: [] }, 403)
    expect(await call(first, "members", target)).toEqual({
      members: [
        { ...owner, name: "alice", email: "alice@example.test", isOwner: true, roles: ["member"] },
      ],
    })
    await server.close()
    server = open()
    expect(await catalog(first)).toEqual(changed)
    await call(other, "members", target, 403)
    expect(await call(first, "list")).toMatchObject({ current: a })
    await call(first, "select", { organizationId: null })
    expect(await call(first, "list")).toMatchObject({ current: null })
    expect(await call(second, "list")).toMatchObject({ current: b })
  } finally {
    await server.close()
  }
}, 30000)

it("keeps global membership management separate from policy editing by default", async () => {
  await using dir = await mkdtempDisposable(join(tmpdir(), "org-editor-"))
  const database = testDatabase(join(dir.path, "test.sqlite"))
  const origin = "https://localhost:4173"
  const server = createCombinedHandler({
    origin,
    database,
    roleEditor: { actions: ["reports.read"] },
  })
  const post = (path: string, body: unknown, cookie = "") =>
    server.fetch(
      new Request(origin + path, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json", "x-effect-auth-csrf": "1" },
        body: JSON.stringify(body),
      }),
    )
  try {
    const login = async (displayName: string) => {
      const email = displayName + "@example.test"
      const password = crypto.randomUUID()
      const registered = await post(AuthApi.actions.register.route.path, {
        payload: {
          requestId: crypto.randomUUID(),
          registration: { displayName },
          email,
          newPassword: password,
        },
      })
      expect(await registered.json()).toMatchObject({ _tag: "Success" })
      const signed = await post(AuthApi.actions.passwordSignIn.route.path, {
        payload: { email, password },
      })
      const cookie = EffectString.split(signed.headers.get("set-cookie") ?? "", ";")[0]
      if (!cookie) throw new Error("No session issued")
      return cookie
    }
    const owner = await login("owner")
    const manager = await login("manager")
    const created = await post("/auth/organizations/create", { name: "Team" }, owner)
    const target = Schema.decodeUnknownSync(
      Schema.Struct({ organizationId: Schema.NonEmptyString }),
    )(await created.json())
    await seedAdmin(database, "manager@example.test")
    expect((await post("/auth/organizations/members", target, manager)).status).toBe(200)
    expect((await post("/auth/organizations/roleCatalog", target, owner)).status).toBe(200)
    const denied = await post("/auth/organizations/roleCatalog", target, manager)
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({ error: "PermissionDenied" })
  } finally {
    await server.close()
  }
}, 30000)
