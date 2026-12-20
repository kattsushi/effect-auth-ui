import { copyFileSync, readdirSync, readFileSync } from "node:fs"

const { files } = JSON.parse(readFileSync("package.json", "utf8"))
const outputs = new Set(files)
for (const file of readdirSync("dist")) {
  if (!outputs.has(`dist/${file}`)) throw new Error(`Unexpected build output: dist/${file}`)
}
copyFileSync("../../LICENSE", "dist/LICENSE")
