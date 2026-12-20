import * as AccountServer from "../../../registry/server/account/mail.ts"
import * as InvitationMail from "../../../registry/server/organizations/invitation-mail.ts"
import { expect, it } from "@effect/vitest"
import { EmailDelivery, Schema as AuthSchema, WebCrypto } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { makePolicy } from "../src/server/auth.ts"

it.effect("defaults invitation mail to English without a recipient preference", () =>
  Effect.gen(function* () {
    const email = AuthSchema.Email.make("recipient@example.test")
    const message = yield* InvitationMail.message(email, "Demo")
    expect(message.to).toBe(email)
    expect(message.subject).toBe("Organization invitation")
    expect(Redacted.value(message.text)).toBe(
      "You have been invited to Demo. Sign in and open Organizations to review your invitation.",
    )
  }),
)

it.effect("renders each request independently and keeps the verification value private", () =>
  Effect.gen(function* () {
    const renderer = yield* EmailDelivery.EmailRenderer
    const render = (locale: string) =>
      renderer.render(
        EmailDelivery.EmailTemplate.make({
          purpose: EmailDelivery.EmailTemplate.fields.purpose.make("email-address-verification"),
          locale,
          content: { _tag: "Code", code: Redacted.make("synthetic") },
          expiresAtMillis: 0,
        }),
      )
    const [spanish, english, fallback] = yield* Effect.all(
      [render("ES-ar"), render("en"), render("fr")],
      { concurrency: "unbounded" },
    )
    expect(spanish.subject).toBe("Confirmación")
    expect(spanish.html).toBeUndefined()
    expect(Redacted.value(spanish.text)).toBe("Código: synthetic\n\nVence en 1 min.")
    expect(Redacted.isRedacted(spanish.text)).toBe(true)
    for (const message of [english, fallback]) {
      expect(message.subject).toBe("Your verification code")
      expect(Redacted.value(message.text)).toBe(
        "Your verification code is synthetic\n\nIt expires in 1 minute. If you did not request it, ignore this email.",
      )
    }
  }).pipe(
    Effect.provide(
      makePolicy(undefined, {
        es: {
          subject: "Confirmación",
          prefix: "Código:",
          footer: (minutes) => `Vence en ${minutes} min.`,
        },
      }).pipe(Layer.provide(WebCrypto.layer)),
    ),
  ),
)

it.effect("uses the recipient preference and falls back to the application language", () =>
  Effect.gen(function* () {
    const email = AuthSchema.Email.make("recipient@example.test")
    const options = {
      defaultLocale: "es-AR",
      messages: { en: { subject: "Join", text: (name: string) => `Join ${name}` } },
    }
    const english = yield* InvitationMail.message(email, "Demo", {
      ...options,
      recipientLocale: (to) => {
        expect(to).toBe(email)
        return Effect.succeed("en-US")
      },
    })
    expect(english.to).toBe(email)
    expect(english.subject).toBe("Join")
    expect(Redacted.value(english.text)).toBe("Join Demo")
    const fallback = yield* InvitationMail.message(email, "Demo", {
      ...options,
      recipientLocale: () => Effect.fail({ _tag: "Unavailable" }),
    })
    expect(fallback.to).toBe(email)
    expect(fallback.subject).toBe("Invitación a una organización")
    expect(Redacted.value(fallback.text)).toBe(
      "Te han invitado a Demo. Inicia sesión y abre Organizaciones para revisar la invitación.",
    )
  }),
)

it.effect("renders Spanish verification through the public Yielded renderer layer", () =>
  Effect.gen(function* () {
    const renderer = yield* EmailDelivery.EmailRenderer
    const message = yield* renderer.render(
      EmailDelivery.EmailTemplate.make({
        purpose: EmailDelivery.EmailTemplate.fields.purpose.make("email-address-verification"),
        locale: "es-MX",
        content: { _tag: "Code", code: Redacted.make("synthetic") },
        expiresAtMillis: 0,
      }),
    )
    expect(message.subject).toBe("Tu código de verificación")
    expect(Redacted.value(message.text)).toBe(
      "Tu código de verificación es synthetic\n\nCaduca en 1 minuto. Si no lo solicitaste, ignora este correo.",
    )
    expect(message.html).toBeUndefined()
  }).pipe(Effect.provide(AccountServer.verificationRenderer())),
)

it.effect("reports rejected invitation mail without retrying", () =>
  Effect.gen(function* () {
    const email = AuthSchema.Email.make("recipient@example.test")
    const recipients: Array<AuthSchema.Email> = []
    const notify = InvitationMail.notify({
      send: (mail) => {
        recipients.push(mail.to)
        return Effect.fail(EmailDelivery.EmailNotAccepted.make({}))
      },
    })
    expect(yield* notify({ email, organizationName: "Demo" })).toBe("rejected")
    expect(recipients).toEqual([email])
  }),
)
