import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { hasPreviewAccess } from "../example-previews/index.mjs"
import type { DemoPlan } from "./config.ts"
import { admit } from "./policy.ts"

export type Challenge = Awaited<ReturnType<Parameters<typeof admit>[3]>>

export interface GatewayOptions {
  readonly policy: DemoPlan
  readonly host: string
  readonly edge: (key: string) => Promise<boolean>
  readonly ipKey: (ip: string) => Promise<string>
  readonly verify: (token: string) => Promise<Challenge>
  readonly forward: (request: Request) => Promise<Response>
}

const decodeChallenge = Schema.decodeUnknownEffect(
  Schema.Union([
    Schema.Struct({ success: Schema.Literal(false) }),
    Schema.Struct({
      success: Schema.Literal(true),
      hostname: Schema.NonEmptyString,
      action: Schema.NonEmptyString,
    }),
  ]),
)

class SiteverifyUnavailable extends Data.TaggedError("SiteverifyUnavailable") {}

const checkToken = Effect.fn("Demo.siteverify")(function* (
  secret: string,
  token: string,
  send: typeof fetch,
) {
  const response = yield* Effect.tryPromise(() =>
    send("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    }),
  )
  if (!response.ok) return yield* new SiteverifyUnavailable()
  const result = yield* decodeChallenge(yield* Effect.tryPromise(() => response.json()))
  return result.success ? result : { success: false, hostname: "", action: "" }
})

export function siteverify(secret: string, token: string, send = fetch): Promise<Challenge> {
  return Effect.runPromise(checkToken(secret, token, send))
}

const protectedActions = new Map<string, "register" | "login">([
  ["/auth/register", "register"],
  ["/auth/passwordSignIn", "login"],
])
const mutations = new Set([
  ...protectedActions.keys(),
  "/auth/getSession",
  "/auth/signOut",
  "/auth/renewSession",
  "/auth/beginEmailAddress",
  "/auth/requestEmailVerification",
  "/auth/completeEmailVerification",
  "/auth/admin/page",
  "/auth/admin/search",
  "/auth/admin/detail",
  "/auth/admin/sessions",
  "/auth/admin/revoke",
  "/auth/admin/revokeAll",
  "/auth/admin/grant",
  "/auth/admin/remove",
  "/auth/organizations/list",
  "/auth/organizations/create",
  "/auth/organizations/select",
  "/auth/organizations/members",
  "/auth/organizations/roles",
  "/auth/organizations/changeRoles",
  "/auth/organizations/setOwner",
  "/auth/organizations/remove",
  "/auth/organizations/search",
  "/auth/organizations/roleCatalog",
  "/auth/organizations/previewRole",
  "/auth/organizations/applyRole",
  "/auth/organizations/invitationHistory",
  "/auth/organizations/rejectInvitation",
  "/auth/organizations/resendInvitation",
  "/auth/organizations/invite",
  "/auth/organizations/invitations",
  "/auth/organizations/revokeInvitation",
  "/auth/organizations/inbox",
  "/auth/organizations/acceptInvitation",
])

async function boundedBody(request: Request) {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const buffer = new Uint8Array(16384)
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) return buffer.subarray(0, size)
      if (chunk.value.byteLength > buffer.length - size) {
        void reader.cancel().catch(() => undefined)
        return null
      }
      buffer.set(chunk.value, size)
      size += chunk.value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}

const deny = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } })

export async function gateway(request: Request, options: GatewayOptions): Promise<Response> {
  const { host, policy } = options
  try {
    const accessVerified = hasPreviewAccess(request, host, policy.worker.preview)
    if (policy.requireAccess && !accessVerified) return deny(403)
    const url = new URL(request.url)
    const path = url.pathname
    const read = path === "/auth/requireSession"
    if (!read && !mutations.has(path)) return deny(404)
    const { method, headers } = request
    if (method !== (read ? "GET" : "POST")) return deny(405)
    const origin = headers.get("origin")
    const ip = headers.get("cf-connecting-ip")
    if (
      !host ||
      url.origin !== `https://${host}` ||
      (headers.has("host") && headers.get("host") !== host) ||
      (policy.worker.domain !== undefined && policy.worker.domain !== host) ||
      ((!read || origin !== null) && origin !== url.origin) ||
      (!read && headers.get("x-effect-auth-csrf") !== "1") ||
      !ip ||
      !/^[a-fA-F0-9:.]+$/.test(ip)
    )
      return deny(403)
    const ipKey = await options.ipKey(ip)
    if (!/^[a-f0-9]{64}$/.test(ipKey)) return deny(403)
    const edgeAllowed = await options.edge(ipKey)
    if (edgeAllowed !== true) return deny(429)
    const body = await boundedBody(request)
    if (!body) return deny(413)

    // Rebuild from the contract, never copy internal, forwarding or framing headers.
    const clean = new Headers()
    for (const name of ["origin", "cookie", "content-type", "x-effect-auth-csrf"]) {
      const value = headers.get(name)
      if (value !== null) clean.set(name, value)
    }
    const forward = () =>
      options.forward(new Request(url.href, { method, headers: clean, body: read ? null : body }))
    const action = protectedActions.get(path)
    if (!action) return await forward()
    const token = headers.get("x-demo-turnstile")
    if (!token || !/^[a-zA-Z0-9._-]{1,2048}$/.test(token)) return deny(403)
    let response: Response | undefined
    const status = await Effect.runPromise(
      admit(
        policy,
        host,
        {
          method,
          host: url.host,
          origin: origin ?? "",
          action,
          bytes: body.byteLength,
          ipKey,
          edgeAllowed,
          accessVerified,
        },
        () => options.verify(token),
        async (_, key) => {
          clean.set("x-demo-key", key)
          response = await forward()
          return response.status !== 429
        },
      ),
    )
    return response ?? deny(status)
  } catch {
    return deny(503)
  }
}
