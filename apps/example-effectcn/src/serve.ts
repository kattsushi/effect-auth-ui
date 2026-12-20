import { once } from "node:events"
import { readFile, readdir } from "node:fs/promises"
import { createServer } from "node:http"
import { isAbsolute } from "node:path"
import { api } from "./backend/api.ts"
import { initialDocument } from "./backend/document.ts"
import { middleware } from "./backend/middleware.ts"

// Snapshot the trusted build at startup. A request can only look up an exact public URL.
async function publicAssets() {
  const root = new URL("../dist/", import.meta.url)
  const assets = new Map<string, { type: string; bytes: Buffer }>()
  for (const file of await readdir(new URL("assets/", root), { withFileTypes: true })) {
    if (!file.isFile() || !/^(index|spanish)-[\w-]+\.(js|css)$/.test(file.name)) continue
    const type = file.name.endsWith(".js") ? "text/javascript" : "text/css"
    const path = `assets/${file.name}`
    assets.set("/" + path, { type, bytes: await readFile(new URL(path, root)) })
  }
  for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.txt"]) {
    assets.set("/" + name, { type: "text/plain", bytes: await readFile(new URL(name, root)) })
  }
  return assets
}

export async function serve({
  origin,
  filename,
  port = 8080,
  language = "en",
  delivery,
}: {
  origin: string
  filename: string
  port?: number
  language?: string | undefined
  delivery?: Parameters<typeof api>[2]
}) {
  if (
    !origin.startsWith("https://") ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin
  ) {
    throw new Error("EAU_ORIGIN must be a canonical HTTPS origin without a trailing slash")
  }
  if (!isAbsolute(filename)) throw new Error("EAU_DATABASE must be an absolute SQLite file path")
  const document = await initialDocument(language)
  const assets = await publicAssets()
  const auth = api(origin, filename, delivery)
  const route = middleware(origin, (request) => auth.handler(request), document, language)
  const server = createServer((req, res) => {
    // The trusted proxy overwrites this header and preserves Host. Never infer the origin.
    if (req.headers["x-forwarded-proto"] !== "https") {
      res.writeHead(403).end()
      return
    }
    void route(req, res, () => {
      const asset = assets.get(req.url?.split("?", 1)[0] ?? "")
      if (!asset || req.method !== "GET") {
        res.writeHead(404).end()
        return
      }
      res
        .writeHead(200, { "Content-Type": asset.type, "X-Content-Type-Options": "nosniff" })
        .end(asset.bytes)
    })
  })
  server.listen(port, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Expected a loopback listener")
  return {
    port: address.port,
    close: () => server[Symbol.asyncDispose]().finally(auth.dispose),
  }
}

if (import.meta.main) {
  const server = await serve({
    origin: process.env["EAU_ORIGIN"] ?? "",
    filename: process.env["EAU_DATABASE"] ?? "",
    language: process.env["EAU_LOCALE"],
    port: Number(process.env["EAU_PORT"] ?? 8080),
  })
  console.log(`Demo listening on 127.0.0.1:${server.port}`)
  process.once("SIGINT", server.close)
  process.once("SIGTERM", server.close)
}
