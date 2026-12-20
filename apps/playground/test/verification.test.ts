import { mkdtempDisposable } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { testDatabase } from "./database.ts"
import { expect, it } from "@effect/vitest"
import { EmailDelivery, Proofs, Schema as AuthSchema } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { createCombinedHandler } from "../src/server/combined.ts"
import { createAuthHandler, verifiedEmail } from "../src/server/auth.ts"

it(
  "confirms only the session's password address with the original bound code and preserves access",
  () => run(false),
  30000,
)
it(
  "accepts only after native verification and preserves pending invitations on ambiguous delivery",
  () => run(true),
  30000,
)

async function run(withInvitations: boolean) {
  await using directory = await mkdtempDisposable(join(tmpdir(), "verification-"))
  const database = testDatabase(join(directory.path, "accounts.db"))
  const origin = "https://localhost:4173"
  const mail: Array<string> = []
  let ambiguous = false
  const create = withInvitations ? createCombinedHandler : createAuthHandler
  const email = "member@example.test"
  const server = create({
    database,
    origin,
    invitationMail: {
      defaultLocale: "es-CO",
      recipientLocale: (recipient: string) =>
        recipient === email ? Effect.succeed("en-US") : Effect.fail({ _tag: "LocaleUnavailable" }),
      messages: { es: { subject: "Invitación", text: (name: string) => `Únete a ${name}.` } },
    },
    delivery: {
      send: ({ subject, text, html }) =>
        ambiguous
          ? Effect.fail(EmailDelivery.EmailAcceptanceUnknown.make({}))
          : Effect.sync(() => {
              mail.push(`${subject}\n${Redacted.value(text)}${html === undefined ? "" : " (HTML)"}`)
            }),
    },
  })
  const call = (name: string, payload: unknown, cookie = "") =>
    server.fetch(
      new Request(`${origin}/auth/${name}`, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json", "x-effect-auth-csrf": "1" },
        body: JSON.stringify({ payload }),
      }),
    )
  const password = crypto.randomUUID()
  const login = () => call("passwordSignIn", { email, password })
  const cookie = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? ""
  try {
    expect(
      (
        await call("register", {
          requestId: crypto.randomUUID(),
          email,
          newPassword: password,
          registration: { displayName: "Member" },
        })
      ).status,
    ).toBe(200)
    const session = cookie(await login())
    const current = () =>
      server.fetch(new Request(origin + "/auth/requireSession", { headers: { cookie: session } }))
    const {
      value: { subjectId },
    } = Schema.decodeUnknownSync(
      Schema.Struct({ value: Schema.Struct({ subjectId: AuthSchema.SubjectId }) }),
    )(await (await current()).json())
    const otherEmail = "another@example.test"
    const otherPassword = crypto.randomUUID()
    expect(
      (
        await call("register", {
          requestId: crypto.randomUUID(),
          email: otherEmail,
          newPassword: otherPassword,
          registration: { displayName: "Another" },
        })
      ).status,
    ).toBe(200)
    const other = await call("passwordSignIn", { email: otherEmail, password: otherPassword })
    expect(other.status).toBe(200)
    const org = (action: string, body: unknown, token = cookie(other)) =>
      server.fetch(
        new Request(`${origin}/auth/organizations/${action}`, {
          method: "POST",
          headers: {
            origin,
            cookie: token,
            "content-type": "application/json",
            "x-effect-auth-csrf": "1",
          },
          body: JSON.stringify(body),
        }),
      )
    const prepareInvitation = async () => {
      const { organizationId } = Schema.decodeUnknownSync(
        Schema.Struct({ organizationId: Schema.String }),
      )(await (await org("create", { name: "Demo" })).json())
      const input = { organizationId, email, roles: ["member"] }
      expect((await org("invite", input, "")).status).toBe(401)
      expect((await org("invite", { ...input, isOwner: true })).status).toBe(400)
      expect((await org("invite", input, session)).status).toBe(403)
      expect((await org("invite", { ...input, locale: "es" })).status).toBe(400)
      const sent = await org("invite", input)
      expect(sent.status).toBe(200)
      expect(sent.headers.get("cache-control")).toBe("no-store")
      const { invitation, notification } = Schema.decodeUnknownSync(
        Schema.Struct({
          invitation: Schema.Struct({ invitationId: Schema.String }),
          notification: Schema.String,
        }),
      )(await sent.json())
      expect(notification).toBe("accepted")
      expect(mail).toEqual([
        "Organization invitation\nYou have been invited to Demo. Sign in and open Organizations to review your invitation.",
      ])
      const target = { organizationId, ...invitation }
      expect((await org("invitationHistory", { organizationId }, session)).status).toBe(403)
      expect((await org("resendInvitation", target, session)).status).toBe(403)
      expect((await org("resendInvitation", { ...target, email })).status).toBe(400)
      expect((await org("rejectInvitation", invitation, session)).status).toBe(404)
      expect(mail).toHaveLength(1)
      expect(await (await org("resendInvitation", target)).json()).toEqual({
        notification: "accepted",
      })
      expect(mail.pop()).toEqual(mail[0])
      expect(await (await org("invitationHistory", { organizationId })).json()).toMatchObject({
        invitations: [{ ...invitation, status: "pending" }],
      })
      const fallback = { ...input, email: "fallback@example.test" }
      expect(await (await org("invite", fallback)).json()).toMatchObject({
        notification: "accepted",
      })
      expect(mail[1]).toBe("Invitación\nÚnete a Demo.")
      expect((await org("invite", fallback)).status).toBe(409)
      mail.length = 0
      expect((await org("invite", input)).status).toBe(409)
      expect(await (await org("inbox", {}, session)).json()).toEqual({
        invitations: [],
        verified: false,
      })
      expect((await org("acceptInvitation", invitation, session)).status).toBe(404)
      expect((await org("acceptInvitation", { ...invitation, email }, session)).status).toBe(400)
      return async () => {
        expect(await (await org("inbox", {}, session)).json()).toMatchObject({
          verified: true,
          invitations: [invitation],
        })
        expect((await org("acceptInvitation", invitation, session)).status).toBe(200)
        expect((await org("acceptInvitation", invitation, session)).status).toBe(404)
        expect(await (await org("list", {}, session)).json()).toEqual({
          organizations: [{ organizationId, name: "Demo" }],
          current: null,
        })
        ambiguous = true
        const pending = await org("invite", { ...input, email: "pending@example.test" })
        expect(await pending.json()).toMatchObject({ notification: "unknown" })
        const listed = await org("invitations", { organizationId })
        const { invitations } = Schema.decodeUnknownSync(
          Schema.Struct({
            invitations: Schema.Array(Schema.Struct({ invitationId: Schema.String })),
          }),
        )(await listed.json())
        expect(invitations.length).toBe(2)
        for (const pendingInvitation of invitations) {
          expect(
            (await org("revokeInvitation", { organizationId, ...pendingInvitation })).status,
          ).toBe(200)
        }
        expect(await (await org("invitations", { organizationId })).json()).toEqual({
          invitations: [],
        })
      }
    }
    const accept = withInvitations ? await prepareInvitation() : undefined
    const flowId = crypto.randomUUID()
    const begin = () => call("beginEmailAddress", { flowId }, session)
    const started = await begin()
    expect(started.status).toBe(200)
    const bound = session + "; " + cookie(started)
    const read = () => Effect.runPromise(verifiedEmail(subjectId).pipe(Effect.provide(database)))
    expect(await read()).toBeNull()
    const base = { flowId, commandId: crypto.randomUUID(), email }
    const request = (target: string, cookies: string) =>
      call(
        "requestEmailVerification",
        {
          ...base,
          email: target,
          requestId: crypto.randomUUID(),
          locale: withInvitations ? "es-MX" : "en",
        },
        cookies,
      )
    expect((await request(email, cookie(started))).status).toBe(400)
    expect((await request(email, session)).status).toBe(400)
    expect((await request("other@example.test", bound)).status).toBe(400)
    const issued = await request(email, bound)
    expect(issued.status).toBe(200)
    const {
      value: { reference },
    } = Schema.decodeUnknownSync(Schema.Struct({ value: Proofs.ProofRequestReceipt }))(
      await issued.json(),
    )
    await expect.poll(() => mail.length).toBe(1)
    expect(
      String.startsWith(
        mail[0] ?? "",
        withInvitations
          ? "Tu código de verificación\nTu código de verificación es "
          : "Your verification code\nYour verification code is ",
      ),
    ).toBe(true)
    const secret = mail[0]?.match(/\b\d{6}\b/u)?.[0]
    expect(Boolean(secret)).toBe(true)
    const complete = (cookies: string) =>
      call("completeEmailVerification", { ...base, reference, secret }, cookies)
    expect((await complete(session + "; " + cookie(await begin()))).status).toBe(400)
    expect(await read()).toBeNull()
    expect((await complete(cookie(other) + "; " + cookie(started))).status).toBe(400)
    expect(await read()).toBeNull()
    const result = await complete(bound)
    expect(result.status).toBe(200)
    expect(await read()).toBe(email)
    expect((await complete(bound)).status).toBe(400)
    expect((await current()).status).toBe(200)
    expect((await login()).status).toBe(200)
    await accept?.()
  } finally {
    await server.close()
  }
}
