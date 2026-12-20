import { mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { createCombinedHandler } from "./server/combined.ts"
import { makeTestInbox } from "./server/test-inbox.ts"
import { examples, serve } from "./preview.ts"

const example = process.argv[2]
if (example !== undefined && example !== "example-uicontext" && example !== "example-effectcn") {
  throw new Error("Unknown account example")
}
const { port, host } = example ? examples[example] : { port: 4173, host: "127.0.0.1" }
const origin = "https://" + host + ":" + port
const directory = new URL(example ? "../../" + example + "/.data/" : "../.data/", import.meta.url)
const inbox = process.env["EAU_TEST_INBOX"] === "1" ? makeTestInbox(origin) : undefined
if (!inbox) await mkdir(directory, { recursive: true, mode: 0o700 })
const auth = createCombinedHandler({
  ...(inbox ? { delivery: inbox.delivery } : {}),
  filename: inbox ? ":memory:" : fileURLToPath(new URL("accounts.sqlite", directory)),
  origin,
  organizationOptions: { allowSlug: true },
  roleEditor: { actions: ["reports.read", "reports.export", "members.manage"] },
  manageOrganizationRoles: true,
})
const server = await serve(
  port,
  async (request) =>
    inbox && new URL(request.url).pathname === "/auth/_test/inbox"
      ? inbox.read(request)
      : auth.fetch(request),
  example,
  process.env["EAU_LOCALE"],
)
if (example) console.log(origin)
else server.printUrls()

const shutdown = () => {
  void server.close().finally(auth.close)
}
process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)
