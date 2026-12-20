import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const dist = new URL("../../../apps/docs/dist/", import.meta.url)
const links = (html) => [...html.matchAll(/<a\b[^>]* href="(\/[^"#]*)/g)].map((match) => match[1])

for (const topic of ["components", "effectcn"]) {
  const path = (slug) => `/${topic}/${slug ? `${slug}/` : ""}`
  const read = (slug) => readFileSync(new URL(`${path(slug).slice(1)}index.html`, dist), "utf8")

  test(`${topic}: sidebar leads from setup to account views, features, utilities and reference`, () => {
    const html = read("")
    const sidebar = html.split("</starlight-sidebar-topics-dropdown>")[1].split("<main")[0]
    const routes = links(sidebar)
    const sequence = [
      "",
      "getting-started",
      "authentication",
      "sign-in",
      "sign-up",
      "session",
      "user-button",
      "organizations",
      "admin",
      "localization",
    ].map(path)
    sequence.push("/reference/")
    assert.deepEqual(
      routes.filter((route) => sequence.includes(route)),
      sequence,
    )
    assert.equal(routes.at(-1), "/reference/")
    assert.ok(routes.every((route) => route.startsWith(path("")) || route === "/reference/"))
  })

  test(`${topic}: installation explains npm resolution and the server entry point`, () => {
    for (const [feature, binding] of Object.entries({
      account: "makeAccountServer",
      admin: "adminRoutes",
      organizations: "organizationRoutes",
    })) {
      const page = read(`${feature}-installation`)
        .split('class="sl-markdown-content"')[1]
        .replace(/<[^>]+>/g, "")
      assert.ok(page.includes("registryDependencies"), feature)
      assert.ok(page.includes(`@effect-auth-ui/${feature}@`), feature)
      assert.ok(page.includes(binding), feature)
      assert.ok(page.includes("--dry-run"), feature)
      assert.equal(page.includes("AvatarPresence"), topic === "components")
    }
  })

  test(`${topic}: guide text links each next step without switching libraries`, () => {
    for (const [slug, next] of Object.entries({
      "": ["getting-started", "authentication", "sign-in"],
      "getting-started": ["authentication"],
      authentication: ["sign-in", "session", "organizations", "admin", "/reference/account/"],
      "sign-in": ["sign-up", "session"],
      session: ["user-button", "/reference/account/"],
      "organizations-installation": ["organizations-panel"],
      "organizations-panel": ["organization-members", "/reference/organizations/"],
      "admin-installation": ["admin-panel"],
      "admin-panel": ["admin-user-list", "/reference/admin/"],
    })) {
      const body = read(slug).split('class="sl-markdown-content"')[1].split("<footer")[0]
      const routes = links(body)
      for (const target of next) {
        const href = target.startsWith("/") ? target : path(target)
        assert.ok(routes.includes(href), `${path(slug)} should link to ${href}`)
      }
    }
  })
}
