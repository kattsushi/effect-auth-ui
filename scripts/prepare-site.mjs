import { lstat, readFile, readdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const maxBytes = 25 * 1024 * 1024
const manifest = "r/registry.json"
const reserved = /^(?:_worker\.js|_routes\.json|_headers|_redirects|installed)$/i
const sensitive =
  /(?:^|[._-])(?:env|dev\.vars|secrets?|credentials?|id_rsa|id_ed25519|pem|key|p12|pfx|jks)(?:[._-]|$)/i
const workersOrigin = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+workers\.dev$/

function check(valid, file) {
  if (!valid) throw new Error(`Invalid site artifact: ${file}`)
}

// The caller owns a fresh, exclusively held extraction directory. Never follow
// links or load code from it; finish validation before making the first edit.
export async function prepareSite(directory, stage, origin) {
  if (typeof stage !== "string" || !/^(?:main|prod|pr-[1-9][0-9]*)$/.test(stage))
    throw new Error("Invalid stage")
  if (typeof origin !== "string" || origin.length > 261 || !workersOrigin.test(origin))
    throw new Error("Invalid origin")
  const root = resolve(directory)
  const files = new Map()
  const folders = new Set()
  const noindex = stage !== "prod"

  async function inspect(file) {
    const path = join(root, file)
    const stat = await lstat(path)
    if (stat.isDirectory()) {
      folders.add(file)
      for (const name of await readdir(path)) {
        check(
          !name.startsWith(".") &&
            !reserved.test(name) &&
            !sensitive.test(name) &&
            !/[\\\x00-\x1f\ufffd]/.test(name),
          name,
        )
        await inspect(file ? `${file}/${name}` : name)
      }
      return
    }
    check(file && stat.isFile() && stat.nlink === 1 && stat.size <= maxBytes, file)
    files.set(file, stat.size)
    check(files.size + Number(noindex) <= 20_000, "file count")
  }
  await inspect("")
  for (const file of [
    "index.html",
    "releases/index.html",
    "LICENSE",
    "THIRD_PARTY_NOTICES.txt",
    "r/LICENSE",
    manifest,
  ])
    check(files.get(file) > 0, file)

  async function readText(file) {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await readFile(join(root, file)),
    )
  }
  async function json(file) {
    check(files.has(file), file)
    try {
      return JSON.parse(await readText(file))
    } catch {
      throw new Error(`Invalid site artifact: ${file}`)
    }
  }
  const registry = await json(manifest)
  check(
    registry?.homepage === "http://127.0.0.1:4350" &&
      Array.isArray(registry.items) &&
      registry.items.length,
    manifest,
  )
  const expected = new Set([manifest, "r/LICENSE"])
  for (const item of registry.items) {
    const name = item?.name
    check(typeof name === "string" && /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(name), manifest)
    const file = `r/${name}.json`
    check(!expected.has(file) && (await json(file))?.name === name, file)
    expected.add(file)
    let parent = file.slice(0, file.lastIndexOf("/"))
    while (parent !== "r") {
      folders.delete(parent)
      parent = parent.slice(0, parent.lastIndexOf("/"))
    }
  }
  for (const folder of folders) check(!folder.startsWith("r/"), folder)
  for (const file of files.keys()) if (file.startsWith("r/")) check(expected.has(file), file)

  registry.homepage = origin
  const output = JSON.stringify(registry, null, 2) + "\n"
  check(Buffer.byteLength(output) <= maxBytes, manifest)
  // Validate generated text without changing the hashed assets or HTML.
  for (const file of files.keys()) {
    if (/\.(?:html|js)$/.test(file) && !/(?:^|\/)vendor(?:[./_-]|$)/i.test(file))
      await readText(file)
  }
  await writeFile(join(root, manifest), output)
  if (noindex)
    await writeFile(join(root, "_headers"), "/*\n  X-Robots-Tag: noindex\n", { flag: "wx" })
}
