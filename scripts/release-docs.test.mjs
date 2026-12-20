import assert from "node:assert/strict"
import test from "node:test"
import { registryExample } from "../apps/docs/src/components/registry-origin.ts"

const beta = "0.1.0-beta.1"
const base = `/v/${beta}/`
const unstable = `${beta}.dev.42`

test("only official builds read the live archive list, including releases newer than this snapshot", async () => {
  const { archiveLinks } = await import("../apps/docs/src/doc-versions.ts")
  const requests = []
  const read = async (url, options) => {
    requests.push([url, options.cache])
    return Response.json({ versions: ["0.1.0", unstable, beta, beta, "../", null] })
  }
  assert.deepEqual(await archiveLinks(undefined, read), [])
  assert.deepEqual(await archiveLinks("unstable", read), [])
  assert.deepEqual(requests, [])
  assert.deepEqual(await archiveLinks("beta", read), ["/v/0.1.0/", base])
  assert.deepEqual(requests, [["/versions.json", "no-store"]])
  assert.deepEqual(await archiveLinks("beta", async () => Response.error()), [])
})

test("archive navigation keeps links and previews local without changing code or existing base paths", async () => {
  const { archiveHtml } = await import("../apps/docs/src/doc-versions.ts")
  const html = `<a href="/#components"><a href="/reference/core/#api"><a href="/releases/"><input data-path="/effectcn/"><iframe src="/installed/effectcn/?view=theme"><a href="${base}components/"><a href="//example.test/"><code>/reference/</code>`
  assert.equal(archiveHtml(html, "/"), html)
  assert.equal(
    archiveHtml(html, base),
    `<a href="${base}#components"><a href="${base}reference/core/#api"><a href="${base}releases/"><input data-path="${base}effectcn/"><iframe src="${base}installed/effectcn/?view=theme"><a href="${base}components/"><a href="//example.test/"><code>/reference/</code>`,
  )
})

test("archive registry links and copy commands use the selected base, not the latest registry", () => {
  const command =
    "add https://effect-auth-ui.dev/r/{name}.json https://www.effectcn.com/r/{name}.json"
  for (const origin of ["https://docs.example.workers.dev", "https://effect-auth-ui.dev"]) {
    assert.equal(
      registryExample(command, origin, base),
      `add ${origin}${base}r/{name}.json https://www.effectcn.com/r/{name}.json`,
    )
  }
  assert.equal(registryExample(command, "http://localhost:4321"), command)
})
