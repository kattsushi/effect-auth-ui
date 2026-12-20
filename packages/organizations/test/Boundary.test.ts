import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "@effect/vitest"

for (const name of ["admin", "organizations"]) {
  it(`${name} publishes domain operations without an authorization vendor`, () => {
    const root = new URL(`../../${name}/`, import.meta.url)
    const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"))
    const { devDependencies: _, ...published } = manifest
    const source = new URL("src/", root)
    const files = readdirSync(source, { recursive: true, encoding: "utf8" })
    const boundary = [
      JSON.stringify(published),
      ...files
        .filter((file) => file.endsWith(".ts"))
        .map((file) => readFileSync(join(source.pathname, file), "utf8")),
    ].join("\n")
    expect(boundary.match(/@qadi\/core|@effect-auth-ui\/authorization|\/Qadi/g)).toBeNull()
    if (name === "organizations") {
      expect(boundary.match(/@yielded\/auth|@effect-auth-ui\/account/g)).toBeNull()
    }
  })
}
