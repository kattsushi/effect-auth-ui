import { createHash } from "node:crypto"
import { globSync, readFileSync } from "node:fs"

// Nx ignores files installed by shadcn because they are not tracked by Git.
const root = `apps/${process.argv[2]}/src`
const hash = createHash("sha256")
for (const path of globSync(`${root}/**/*.{ts,css}`).sort()) {
  hash.update(path).update("\0").update(readFileSync(path)).update("\0")
}
console.log(hash.digest("hex"))
