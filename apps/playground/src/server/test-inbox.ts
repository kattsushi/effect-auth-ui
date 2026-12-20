import { EmailDelivery } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"

// Only for a disposable local demo. Anyone with access to this browser can read test mail.
export function makeTestInbox(origin: string) {
  const url = new URL(origin)
  if (
    origin !== url.origin ||
    url.protocol !== "https:" ||
    !["127.0.0.1", "uicontext.localhost", "effectcn.localhost"].includes(url.hostname)
  ) {
    throw new Error("The test inbox requires a local playground origin")
  }
  const messages: EmailDelivery.EmailMessage[] = []
  const delivery = EmailDelivery.EmailDelivery.of({
    send: (message) => {
      if (!message.to.endsWith(".test")) return Effect.fail(EmailDelivery.EmailNotAccepted.make({}))
      return Effect.sync(() => {
        messages.unshift(message)
        if (messages.length > 20) messages.pop()
      })
    },
  })
  const read = (request: Request) => {
    const site = request.headers.get("sec-fetch-site")
    const headers = {
      "cache-control": "no-store",
      "content-type": "text/plain; charset=utf-8",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    }
    if (
      request.method !== "GET" ||
      request.url !== origin + "/auth/_test/inbox" ||
      (site !== "same-origin" && site !== "none") ||
      request.headers.get("sec-fetch-mode") !== "navigate"
    ) {
      return new Response(null, { status: 403, headers })
    }
    const body = messages.map(
      ({ to, subject, text }) => `To: ${to}\nSubject: ${subject}\n\n${Redacted.value(text)}`,
    )
    return new Response(
      ["Local test inbox · fictional accounts only", ...body].join("\n\n---\n\n"),
      { headers },
    )
  }
  return { delivery, read }
}
