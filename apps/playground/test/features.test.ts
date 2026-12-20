import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { expect, it } from "@effect/vitest"
import { createAuthHandler } from "../src/server/auth.ts"
import { createAdminHandler } from "../src/server/admin.ts"
import { createOrganizationsHandler } from "../src/server/organizations.ts"
import { createCombinedHandler } from "../src/server/combined.ts"

const origin = "https://localhost:4173"
for (const [label, open, admin, organizations] of [
  ["account", createAuthHandler, false, false],
  ["admin", createAdminHandler, true, false],
  ["organizations", createOrganizationsHandler, false, true],
  ["combined", createCombinedHandler, true, true],
] as const) {
  it(`${label}: only selected feature routes and tables exist`, async () => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "feature-test-"))
    const filename = join(dir.path, "accounts.sqlite")
    const handler = open({ origin, filename })
    try {
      const request = (path: string, body: unknown) =>
        handler.fetch(
          new Request(origin + path, {
            method: "POST",
            headers: { origin, "content-type": "application/json", "x-effect-auth-csrf": "1" },
            body: JSON.stringify(body),
          }),
        )
      const account = await request("/auth/getSession", {})
      expect(account.status).toBe(200)
      expect(await account.json()).toEqual({ _tag: "Success", value: null })
      expect((await request("/auth/admin/search", { query: "" })).status).toBe(admin ? 401 : 404)
      expect((await request("/auth/organizations/list", {})).status).toBe(organizations ? 401 : 404)
      expect((await request("/auth/organizations/search", { query: "Studio" })).status).toBe(
        admin && organizations ? 401 : 404,
      )
      for (const operation of ["list", "inbox"]) {
        if (!organizations) continue
        const path = `/auth/organizations/${operation}`
        for (const input of [{ actor: "fake" }, [], true]) {
          const rejected = await request(path, input)
          expect(rejected.status).toBe(400)
          expect(rejected.headers.get("cache-control")).toBe("no-store")
          expect(await rejected.json()).toEqual({ error: "InvalidRequest" })
        }
        const anonymous = await request(path, {})
        expect(anonymous.status).toBe(401)
        expect(await anonymous.json()).toEqual({ error: "AuthenticationRequired" })
      }
      // Definition management is opt-in even when membership roles are enabled.
      for (const operation of ["roleCatalog", "previewRole", "applyRole"]) {
        expect((await request(`/auth/organizations/${operation}`, {})).status).toBe(404)
      }
      using db = new DatabaseSync(filename, { readOnly: true })
      const exists = (table: string) =>
        db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table) !==
        undefined
      expect(exists("eau_global_admins")).toBe(admin)
      for (const table of [
        "eau_organizations",
        "eau_memberships",
        "eau_membership_roles",
        "eau_organization_selections",
      ])
        expect(exists(table)).toBe(organizations)
    } finally {
      await handler.close()
    }
  })
}
