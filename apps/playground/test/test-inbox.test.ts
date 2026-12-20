import { expect, it } from "@effect/vitest"
import { Schema as AuthSchema } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { makeTestInbox } from "../src/server/test-inbox.ts"

const origin = "https://127.0.0.1:4173"
const url = origin + "/auth/_test/inbox"
const message = (address: string) => ({
  to: Schema.decodeSync(AuthSchema.Email)(address),
  subject: "Sample",
  text: Redacted.make("Plain text only"),
  html: Redacted.make("<script>untrusted</script>"),
})
const open = () =>
  new Request(url, { headers: { "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate" } })

it.effect("keeps fictional deliveries in one local demo and never renders HTML", () =>
  Effect.gen(function* () {
    const inbox = makeTestInbox(origin)
    yield* inbox.delivery.send(message("demo@example.test"))
    const response = inbox.read(open())
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("content-type")).toContain("text/plain")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    const text = yield* Effect.promise(() => response.text())
    expect(text).toContain("demo@example.test")
    expect(text).toContain("Plain text only")
    expect(text).not.toContain("<script>")
    expect(yield* Effect.promise(() => makeTestInbox(origin).read(open()).text())).not.toContain(
      "Plain text only",
    )
  }),
)

it.effect("rejects non-test recipients, other hosts and cross-site reads", () =>
  Effect.gen(function* () {
    const inbox = makeTestInbox(origin)
    expect(yield* Effect.flip(inbox.delivery.send(message("demo@example.org")))).toMatchObject({
      _tag: "EmailNotAccepted",
    })
    expect(yield* Effect.promise(() => inbox.read(open()).text())).not.toContain("demo@example.org")
    expect(() => makeTestInbox("https://example.org")).toThrow()
    for (const req of [
      new Request(url),
      new Request(url, {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" },
      }),
      new Request("https://example.org/auth/_test/inbox", { headers: open().headers }),
      new Request(url, { method: "POST", headers: open().headers }),
    ]) {
      const response = inbox.read(req)
      expect(response.status).toBe(403)
      expect(yield* Effect.promise(() => response.text())).toBe("")
    }
  }),
)
