import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import { build, normalizePath } from "vite"

// Identical screens can hide a client that ignores edits to its installed Account.
for (const provider of ["uicontext", "effectcn"]) {
  test(`${provider} bundles its own editable Account, Admin and Organizations`, async () => {
    const root = fileURLToPath(new URL(`../../example-${provider}/`, import.meta.url))
    const loaded = new Set()
    const result = await build({
      root,
      logLevel: "error",
      build: { write: false },
      plugins: [
        {
          name: "check-example-boundary",
          transform(_, id) {
            loaded.add(normalizePath(id))
          },
        },
      ],
    })
    const modules = [result]
      .flat()
      .flatMap(({ output }) => output)
      .filter((chunk) => chunk.type === "chunk")
      .flatMap((chunk) => Object.keys(chunk.modules))
      .map(normalizePath)
    const installed = normalizePath(root) + "src/ui/auth/account/"
    for (const file of ["account", "mount", "client", "state", "profile"]) {
      expect(modules).toContain(`${installed}${file}.ts`)
    }
    for (const file of ["admin", "admin-panel", "admin-client", "admin-mount"]) {
      expect(modules).toContain(normalizePath(root) + `src/ui/auth/${file}.ts`)
    }
    for (const file of [
      "user-avatar",
      "user-button",
      "settings",
      "organization-selector",
      "organization-membership-client",
      "organizations",
      "organization-policy",
      "organization-verification",
      "organization-state",
      "organization-client",
      "organization-panel",
      "organization-mount",
    ]) {
      expect(modules).toContain(normalizePath(root) + `src/ui/auth/${file}.ts`)
    }
    expect([...loaded].filter((id) => /\/(apps\/playground|registry)\//.test(id))).toEqual([])
  })
}
