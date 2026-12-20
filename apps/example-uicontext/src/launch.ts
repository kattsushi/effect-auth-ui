import { mkdir } from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import basicSsl from "@vitejs/plugin-basic-ssl"
import { createServer, preview } from "vite"
import { api } from "./backend/api.ts"
import { initialDocument } from "./backend/document.ts"
import { middleware } from "./backend/middleware.ts"

const root = new URL("../", import.meta.url)
const resolve = (path: string) => fileURLToPath(new URL(path, root))

// Resolve from the plugin's package, not the application or a sibling workspace.
function developmentMode() {
  const require = createRequire(import.meta.resolve("@effect/ui-devtools/node"))
  try {
    require.resolve("@effect/platform-node/package.json")
    return "inspect-ui"
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND"))
      throw error
    console.warn(
      "DevTools disabled: optional @effect/platform-node is missing. Starting plain development mode.",
    )
    return "development"
  }
}

export async function launch({
  dev = false,
  port = dev ? 5175 : 4175,
  filename,
  language,
  delivery,
}: {
  dev?: boolean
  port?: number
  filename?: string
  language?: string | undefined
  delivery?: Parameters<typeof api>[2]
} = {}) {
  const origin = `https://${dev ? "example-" : ""}uicontext.localhost:${port}`
  const document = !dev && language ? await initialDocument(language) : undefined
  if (!dev && !filename) await mkdir(resolve(".data"), { recursive: true, mode: 0o700 })
  const auth = api(
    origin,
    dev ? ":memory:" : (filename ?? resolve(".data/accounts.sqlite")),
    delivery,
  )
  const route = middleware(origin, (request) => auth.handler(request), document, language)
  const listen = { host: "127.0.0.1", port, strictPort: true, cors: false }
  const options = { root: resolve("."), cacheDir: ".cache/vite" }
  const server = dev
    ? await createServer({
        ...options,
        mode: developmentMode(),
        server: {
          ...listen,
          fs: {
            // Retain Vite's default deny list and keep the host out of the client tree.
            deny: [
              ".env",
              ".env.*",
              "*.{crt,pem,key,p12,pfx,cer,der}",
              ".npmrc",
              ".yarnrc.yml",
              "**/.git/**",
              "**/.data/**",
              "**/src/auth/**",
              "**/src/backend/**",
              "**/src/launch.ts",
            ],
            allow: [
              "src/",
              "index.html",
              "node_modules/",
              "../../node_modules/",
              "../../packages/",
            ].map(resolve),
          },
        },
        plugins: [
          basicSsl(),
          {
            name: "local-auth",
            enforce: "pre",
            configureServer(vite) {
              vite.middlewares.use(route)
            },
          },
        ],
      }).then((vite) => vite.listen())
    : await preview({
        ...options,
        configFile: false,
        preview: listen,
        plugins: [
          basicSsl(),
          {
            name: "local-auth",
            configurePreviewServer(vite) {
              vite.middlewares.use(route)
            },
          },
        ],
      })
  return { origin, close: () => server.close().finally(auth.dispose) }
}

if (import.meta.main) {
  const port = process.env["EAU_PORT"]
  if (port !== undefined && (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)) {
    throw new Error("EAU_PORT must be a port between 1 and 65535")
  }
  const server = await launch({
    ...(port === undefined ? {} : { port: Number(port) }),
    dev: process.argv[2] === "dev",
    language: process.env["EAU_LOCALE"],
  })
  console.log(server.origin)
  process.once("SIGINT", server.close)
  process.once("SIGTERM", server.close)
}
