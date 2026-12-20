import { fileURLToPath } from "node:url"
import basicSsl from "@vitejs/plugin-basic-ssl"
import { createServer } from "vite"
import { authMiddleware } from "./preview.ts"
import { createCombinedHandler } from "./server/combined.ts"

const example = process.argv[2]
if (example !== "example-uicontext" && example !== "example-effectcn") {
  throw new Error("Expected example-uicontext or example-effectcn")
}
// Keep development cookies separate from the persistent previews, even on the same machine.
const port = example === "example-uicontext" ? 5175 : 5176
const origin = `https://${example}.localhost:${port}`
const auth = createCombinedHandler({
  filename: ":memory:",
  origin,
  organizationOptions: { allowSlug: true },
  roleEditor: { actions: ["reports.read", "reports.export", "members.manage"] },
  manageOrganizationRoles: true,
})
const root = new URL(`../../${example}/`, import.meta.url)
const server = await createServer({
  mode: "inspect-ui",
  root: fileURLToPath(root),
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    cors: false,
    fs: {
      allow: ["src/", "index.html", "node_modules/", "../../node_modules/", "../../packages/"].map(
        (path) => fileURLToPath(new URL(path, root)),
      ),
    },
  },
  plugins: [
    basicSsl(),
    {
      name: "example-dev-auth",
      enforce: "pre",
      configureServer(vite) {
        vite.middlewares.use(
          authMiddleware(origin, (request) => auth.fetch(request), undefined, undefined, example),
        )
      },
    },
  ],
})
await server.listen()
console.log(origin)
const shutdown = () => {
  void server.close().finally(auth.close)
}
process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)
