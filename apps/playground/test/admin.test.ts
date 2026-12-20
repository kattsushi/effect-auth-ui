import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runSql } from "../../../packages/core/test/database.ts"
import { seedAdmin, testDatabase } from "./database.ts"
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as EffectString from "effect/String"
import { AuthApi } from "../src/contract/account.ts"
import { createAdminHandler } from "../src/server/admin.ts"

it("protects the directory, privileges and live Yielded sessions on one router", async () => {
  await using directory = await mkdtempDisposable(join(tmpdir(), "admin-"))
  const database = testDatabase(join(directory.path, "accounts.db"))
  const origin = "https://localhost:4173"
  // Existing example installations have no creation column.
  await runSql(
    database,
    (sql) =>
      sql`CREATE TABLE members (
      id TEXT NOT NULL UNIQUE, "displayName" TEXT NOT NULL, email TEXT NOT NULL,
      revision TEXT NOT NULL, status TEXT NOT NULL
    )`,
  )
  const server = createAdminHandler({ origin, database })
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
  const admin = async (
    cookie: string,
    action: string,
    body: unknown,
    status = 200,
    headers = {},
  ) => {
    const response = await post("/auth/admin/" + action, body, cookie, headers)
    expect(response.status).toBe(status)
    expect(response.headers.get("cache-control")).toContain("no-store")
    return response.json()
  }
  const register = async (displayName: string) => {
    const email = EffectString.toLowerCase(displayName) + "@example.test"
    const password = crypto.randomUUID()
    const response = await post(AuthApi.actions.register.route.path, {
      payload: {
        email,
        newPassword: password,
        registration: { displayName },
        requestId: crypto.randomUUID(),
      },
    })
    expect(await response.json()).toMatchObject({ _tag: "Success" })
    const login = async () => {
      const signed = await post(AuthApi.actions.passwordSignIn.route.path, {
        payload: { email, password },
      })
      expect(signed.status).toBe(200)
      return EffectString.split(signed.headers.get("set-cookie") ?? "", ";")[0]
    }
    return { login, cookie: await login(), profile: { displayName, email, status: "active" } }
  }
  try {
    const before = Date.now()
    const owner = await register("Alice")
    const between = Date.now()
    const member = await register("Bob")
    const after = Date.now()
    const search = { query: "" }
    expect(await admin("", "search", search, 401)).toEqual({ error: "AuthenticationRequired" })
    expect(await admin(owner.cookie, "search", search, 403)).toEqual({ error: "PermissionDenied" })
    await seedAdmin(database, owner.profile.email)
    expect(await admin(owner.cookie + "; " + owner.cookie, "search", search, 400)).toEqual({
      error: "InvalidRequest",
    })
    expect(await admin(owner.cookie, "search", { query: "%" })).toEqual({ users: [] })
    const result = await admin(owner.cookie, "search", search)
    expect(result).toEqual({
      users: Array.map([owner, member], ({ profile }) => ({
        ...profile,
        subjectId: expect.any(String),
      })),
    })
    const person = Schema.Struct({
      subjectId: Schema.String,
      email: Schema.String,
      status: Schema.String,
      displayName: Schema.String,
    })
    const {
      users: [alice, bob],
    } = Schema.decodeUnknownSync(Schema.Struct({ users: Schema.Tuple([person, person]) }))(result)
    const target = { subjectId: bob.subjectId }
    expect(await admin(owner.cookie, "search", { query: "BOB" })).toEqual({ users: [bob] })
    expect(await admin(owner.cookie, "detail", target)).toEqual({
      user: { ...bob, emailDomain: "example.test" },
      admin: false,
    })
    expect(await admin(owner.cookie, "detail", { subjectId: crypto.randomUUID() }, 404)).toEqual({
      error: "NotFound",
    })
    expect(await admin(member.cookie, "grant", target, 403)).toEqual({ error: "PermissionDenied" })
    for (const headers of [{ origin: "https://other.test" }, { "x-effect-auth-csrf": "" }]) {
      expect(await admin(owner.cookie, "grant", target, 403, headers)).toEqual({
        error: "Forbidden",
      })
    }
    expect(await admin(owner.cookie, "grant", { ...target, actor: alice.subjectId }, 400)).toEqual({
      error: "InvalidRequest",
    })
    expect(
      await admin(owner.cookie, "grant", target, 400, { "content-type": "text/plain" }),
    ).toEqual({ error: "InvalidRequest" })
    expect(await admin(owner.cookie, "remove", { subjectId: alice.subjectId }, 409)).toEqual({
      error: "LastAdministrator",
    })
    expect(await admin(owner.cookie, "grant", target)).toEqual({ ok: true })
    expect(await admin(member.cookie, "detail", target)).toEqual({
      user: { ...bob, emailDomain: "example.test" },
      admin: true,
    })
    expect(await admin(owner.cookie, "remove", target)).toEqual({ ok: true })
    expect(await admin(member.cookie, "search", search, 403)).toEqual({ error: "PermissionDenied" })
    const filters = {
      query: "TIE",
      page: 1,
      field: "name",
      match: "exact",
      status: "active",
      sort: "nameAsc",
    }
    expect(await admin(member.cookie, "page", filters, 403)).toEqual({ error: "PermissionDenied" })
    for (const invalid of [
      { page: 0 },
      { page: 1.5 },
      { sort: "id" },
      { actor: alice.subjectId },
    ]) {
      expect(await admin(owner.cookie, "page", { ...filters, ...invalid }, 400)).toEqual({
        error: "InvalidRequest",
      })
    }
    const ties = Array.makeBy(27, (index) => ({
      subjectId: "tie-" + String(index).padStart(2, "0"),
      displayName: "Tie",
      email: String(index).padStart(2, "0") + "@tie.test",
      status: index === 0 ? "disabled" : "active",
      admin: false,
    }))
    for (const user of Array.reverse(ties)) {
      await runSql(
        database,
        (sql) =>
          sql`INSERT INTO members (id, "displayName", email, status, revision)
          VALUES (${user.subjectId}, ${user.displayName}, ${user.email}, ${user.status}, 'fixture')`,
      )
    }
    const first = await admin(owner.cookie, "page", filters)
    expect(first).toEqual({ users: ties.slice(1, 26), dates: true, total: 26 })
    expect(await admin(owner.cookie, "page", { ...filters, page: 2 })).toEqual({
      users: ties.slice(26),
      dates: true,
      total: 26,
    })
    expect(await admin(owner.cookie, "page", filters)).toEqual(first)
    expect(await admin(owner.cookie, "page", { ...filters, page: 3 })).toEqual({
      users: [],
      dates: true,
      total: 26,
    })
    expect(await admin(owner.cookie, "page", { ...filters, status: "inactive" })).toEqual({
      users: ties.slice(0, 1),
      dates: true,
      total: 1,
    })
    expect(await admin(owner.cookie, "page", { ...filters, field: "email" })).toEqual({
      users: [],
      dates: true,
      total: 0,
    })
    expect(
      await admin(owner.cookie, "page", {
        ...filters,
        field: "email",
        match: "contains",
        sort: "emailDesc",
      }),
    ).toEqual({ users: Array.reverse(ties).slice(0, 25), dates: true, total: 26 })
    const dates = { ...filters, query: "", sort: "oldest" }
    const oldest = await admin(owner.cookie, "page", dates)
    const dated = Schema.Struct({ ...person.fields, createdAt: Schema.Int, admin: Schema.Boolean })
    const [firstUser, secondUser] = Schema.decodeUnknownSync(
      Schema.Struct({ users: Schema.TupleWithRest(Schema.Tuple([dated, dated]), [person]) }),
    )(oldest).users
    expect(firstUser.createdAt).toBeGreaterThanOrEqual(before)
    expect(firstUser.createdAt).toBeLessThanOrEqual(between)
    expect(secondUser.createdAt).toBeGreaterThanOrEqual(between)
    expect(secondUser.createdAt).toBeLessThanOrEqual(after)
    const aliceRow = { ...alice, admin: true, createdAt: firstUser.createdAt }
    const bobRow = { ...bob, admin: false, createdAt: secondUser.createdAt }
    expect(oldest).toEqual({
      users: [aliceRow, bobRow, ...ties.slice(1, 24)],
      dates: true,
      total: 28,
    })
    expect(await admin(owner.cookie, "page", { ...dates, sort: "newest" })).toEqual({
      users: [bobRow, aliceRow, ...ties.slice(1, 24)],
      dates: true,
      total: 28,
    })
    expect(await admin(owner.cookie, "page", { ...filters, query: "Alice" })).toEqual({
      users: [aliceRow],
      dates: true,
      total: 1,
    })
    const page = await admin(owner.cookie, "sessions", target)
    expect(page).toEqual({
      sessions: [
        {
          sessionId: expect.any(String),
          issuedAt: expect.any(Number),
          expiresAt: expect.any(Number),
          absoluteExpiresAt: expect.any(Number),
        },
      ],
    })
    const {
      sessions: [{ sessionId }],
    } = Schema.decodeUnknownSync(
      Schema.Struct({ sessions: Schema.Tuple([Schema.Struct({ sessionId: Schema.String })]) }),
    )(page)
    expect(await admin(owner.cookie, "sessions", { ...target, cursor: sessionId })).toEqual({
      sessions: [],
    })
    const other = await member.login()
    expect(await admin(owner.cookie, "revoke", { ...target, sessionId })).toEqual({ ok: true })
    expect(await admin(member.cookie, "search", search, 401)).toEqual({
      error: "AuthenticationRequired",
    })
    expect(await admin(owner.cookie, "sessions", target)).toEqual({
      sessions: [expect.objectContaining({ sessionId: expect.any(String) })],
    })
    expect(await admin(other, "search", search, 403)).toEqual({ error: "PermissionDenied" })
    expect(await admin(owner.cookie, "revokeAll", target)).toEqual({ ok: true })
    expect(await admin(other, "search", search, 401)).toEqual({ error: "AuthenticationRequired" })
    expect(await admin(owner.cookie, "sessions", target)).toEqual({ sessions: [] })
  } finally {
    await server.close()
  }
}, 30000)
