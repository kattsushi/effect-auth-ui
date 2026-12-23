import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join } from "node:path"

// Cloudflare's Static Assets router does not propagate ctx.access.
// Bundle only the browser files produced by a fresh UiContext build.
const root = fileURLToPath(new URL("../../apps/example-uicontext/dist/", import.meta.url))
const files = new Map()
function add(path, source, type) {
  files.set(path, [type, readFileSync(source, "utf8")])
}
add("/index.html", join(root, "index.html"), "text/html")
for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.txt"])
  add("/" + name, join(root, name), "text/plain")
add(
  "/demo-challenge.js",
  new URL("../workers/demo-challenge.js", import.meta.url),
  "text/javascript",
)
for (const file of readdirSync(join(root, "assets"), { withFileTypes: true })) {
  if (!file.isFile() || !/^(?:index|spanish)-[\w-]+\.(?:js|css)$/.test(file.name))
    throw Error("Unexpected browser asset")
  add(
    "/assets/" + file.name,
    join(root, "assets", file.name),
    file.name.endsWith(".css") ? "text/css" : "text/javascript",
  )
}
const html = files.get("/index.html")[1]
if (!html.includes("</head>") || !html.includes("/assets/")) throw Error("Missing client entry")
for (const [, path] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g))
  if (!files.has(path)) throw Error("Missing browser asset")
mkdirSync(new URL("./dist/", import.meta.url), { recursive: true })
writeFileSync(
  new URL("./dist/web.js", import.meta.url),
  `const files=new Map(${JSON.stringify([...files])})
export default {async fetch(request){
  const item=files.get(new URL(request.url).pathname)
  if(!item)return new Response(null,{status:404})
  return new Response(item[1],{headers:{"content-type":item[0]+"; charset=utf-8","cache-control":"private, no-store","x-content-type-options":"nosniff"}})
}}
`,
)
