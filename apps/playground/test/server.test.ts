import { testDatabase } from "./database.ts"
import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as String from "effect/String"
import { expect, it } from "@effect/vitest"
import { AuthApi } from "../src/contract/account.ts"
import { createAuthHandler, initialize } from "../src/server/auth.ts"
import { initializePrivileges } from "../../../registry/server/admin/privileges.ts"
import * as Invitations from "@effect-auth-ui/organizations/Invitations"
import * as Membership from "@effect-auth-ui/organizations/Membership"
import * as Organizations from "@effect-auth-ui/organizations/Operations"
import * as RoleEditor from "@effect-auth-ui/organizations/RoleEditor"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

for (const [name, setup, prerequisite] of [
  ["account", initialize],
  ["Admin", Layer.effectDiscard(initializePrivileges)],
  ["Organizations", Layer.effectDiscard(Organizations.initialize)],
  [
    "combined Admin and Organizations",
    Layer.merge(
      Layer.effectDiscard(initializePrivileges),
      Layer.effectDiscard(Organizations.initialize),
    ),
  ],
  [
    "role editor",
    Layer.effectDiscard(Organizations.initializeRoleEditor),
    Organizations.initialize,
  ],
  ["direct Invitations", Layer.effectDiscard(Invitations.initialize), Membership.initialize],
  ["direct RoleEditor", Layer.effectDiscard(RoleEditor.initialize), Membership.initialize],
] as const) {
  it(`initializes ${name} concurrently on a fresh database`, async () => {
    await using directory = await mkdtempDisposable(join(tmpdir(), "schema-"))
    const database = testDatabase(join(directory.path, "shared.db"))
    if (prerequisite) {
      await Effect.runPromise(prerequisite.pipe(Effect.provide(database)))
    }
    // Independent scopes must not share a memoized Layer build or a connection.
    const start = () =>
      Effect.runPromise(Effect.scoped(Layer.build(setup).pipe(Effect.provide(database))))
    expect(await Promise.all(Array.makeBy(6, start))).toHaveLength(6)
  }, 30000)
}

it("enforces registration policy, persistent sign-in and immediate revocation", async () => {
  await using directory = await mkdtempDisposable(join(tmpdir(), "account-"))
  const origin = "https://localhost:4173"
  const database = testDatabase(join(directory.path, "accounts.db"))
  const open = () => createAuthHandler({ origin, database })
  let server = open()
  const call = (
    name: keyof typeof AuthApi.actions,
    payload?: unknown,
    cookie = "",
    from = origin,
    csrf = "1",
  ) => {
    const { path, method } = AuthApi.actions[name].route
    return server.fetch(
      new Request(origin + path, {
        method,
        headers: {
          origin: from,
          cookie,
          "content-type": "application/json",
          "x-effect-auth-csrf": csrf,
        },
        ...(method === "POST" ? { body: JSON.stringify({ payload }) } : {}),
      }),
    )
  }
  const email = "member@example.test"
  const password = crypto.randomUUID()
  const registration = { displayName: "Member" }
  const register = (newPassword: string) =>
    call("register", { requestId: crypto.randomUUID(), email, newPassword, registration })
  const absent = async (cookie = "") => {
    expect(await (await call("getSession", undefined, cookie)).json()).toEqual({
      _tag: "Success",
      value: null,
    })
    const protectedRead = await call("requireSession", undefined, cookie)
    expect(protectedRead.status).toBe(400)
    expect(await protectedRead.json()).toEqual({
      _tag: "Failure",
      error: { _tag: "AuthenticationRequired" },
    })
  }
  try {
    await absent()
    for (const name of ["requestReset", "completeReset", "emailSignIn"]) {
      const response = await server.fetch(new Request(origin + "/auth/" + name, { method: "POST" }))
      expect(response.status).toBe(404)
    }
    for (const invalid of ["", String.slice(crypto.randomUUID(), 0, 14)]) {
      expect(await (await register(invalid)).json()).toEqual({
        _tag: "Failure",
        error: { _tag: "NewPasswordRejected", reason: "too-short" },
      })
    }
    const accepted = { _tag: "Success", value: { _tag: "RegistrationAccepted" } }
    const first = await register(password)
    expect(first.headers.has("set-cookie")).toBe(false)
    expect(await first.json()).toEqual(accepted)
    expect(await (await register(crypto.randomUUID())).json()).toEqual(accepted)
    await absent()
    await server.close()
    server = open()
    const wrong = await call("passwordSignIn", { email, password: crypto.randomUUID() })
    const unknown = await call("passwordSignIn", { email: "absent@example.test", password })
    expect(wrong.status).toBe(unknown.status)
    const rejected = await wrong.json()
    expect(rejected).toMatchObject({ _tag: "Failure", error: { _tag: "PasswordRejected" } })
    expect(await unknown.json()).toEqual(rejected)
    const login = await call("passwordSignIn", { email, password })
    expect(await login.json()).toMatchObject({ _tag: "Success", value: { _tag: "Authenticated" } })
    const header = login.headers.get("set-cookie") ?? ""
    for (const part of ["__Host-", "Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) {
      expect(String.includes(String.toLowerCase(header), String.toLowerCase(part))).toBe(true)
    }
    const cookie = String.split(header, ";")[0]
    await server.close()
    server = open()
    expect((await call("signOut", undefined, cookie, "https://other.test")).status).toBe(403)
    expect((await call("signOut", undefined, cookie, origin, "")).status).toBe(403)
    const reads: Array<keyof typeof AuthApi.actions> = ["getSession", "requireSession"]
    for (const name of reads) {
      const response = await call(name, undefined, cookie)
      expect(response.headers.get("cache-control")).toContain("no-store")
      expect(await response.json()).toMatchObject({
        _tag: "Success",
        value: { claims: { email, ...registration } },
      })
    }
    expect(await (await call("signOut", undefined, cookie)).json()).toEqual({
      _tag: "Success",
      value: { clearCredential: true, invalidation: "revoked" },
    })
    await absent(cookie)
    await server.close()
    server = open()
    await absent(cookie)
  } finally {
    await server.close()
  }
}, 30000)
