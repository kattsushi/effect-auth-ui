import { Email, EmailDelivery } from "@yielded/auth"
import * as DateTime from "effect/DateTime"
import * as Redacted from "effect/Redacted"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

// Yielded also supports adding addresses. Only admit its existing-identifier branch.
export const ownAddress = Layer.effect(
  Email.EmailAddressPersistence,
  Effect.gen(function* () {
    const owner = yield* Email.EmailAddressPersistence
    return Email.EmailAddressPersistence.of({
      ...owner,
      target: Effect.fn(function* (input) {
        const target = yield* owner.target(input)
        if (
          !target.eligible ||
          target.targetIdentifierRevision === undefined ||
          input.sourceCredentialId !== undefined
        )
          return yield* Email.EmailUnavailable.make({})
        return target
      }),
    })
  }),
)

export type MailLanguage = "en" | "es"
export const mailLanguage = (locale?: string): MailLanguage | undefined => {
  if (!locale) return undefined
  if (/^es(?:-[a-z0-9]{1,8})*$/iu.test(locale)) return "es"
  if (/^en(?:-[a-z0-9]{1,8})*$/iu.test(locale)) return "en"
  return undefined
}

// Only the renderer handles the code. Translation callbacks receive no credentials.
type VerificationText = {
  readonly subject: string
  readonly prefix: string
  readonly footer: (minutes: number) => string
}
export type VerificationMessages = Partial<Record<MailLanguage, VerificationText>>
const spanishVerification: VerificationText = {
  subject: "Tu código de verificación",
  prefix: "Tu código de verificación es",
  footer: (minutes) =>
    `Caduca en ${minutes} minuto${minutes === 1 ? "" : "s"}. Si no lo solicitaste, ignora este correo.`,
}

/** Override verification codes only; delegate other templates to the current Yielded renderer. */
export const verificationRenderer = (messages: VerificationMessages = {}) =>
  Layer.effect(
    EmailDelivery.EmailRenderer,
    Effect.gen(function* () {
      const original = yield* EmailDelivery.EmailRenderer
      return {
        render: Effect.fnUntraced(function* (message: EmailDelivery.EmailTemplate) {
          const language = mailLanguage(message.locale) ?? "en"
          const text = messages[language] ?? (language === "es" ? spanishVerification : undefined)
          if (
            !text ||
            message.purpose !== "email-address-verification" ||
            message.content._tag !== "Code"
          )
            return yield* original.render(message)
          const now = DateTime.toEpochMillis(yield* DateTime.now)
          const minutes = Math.max(1, Math.ceil((message.expiresAtMillis - now) / 60_000))
          return {
            subject: text.subject,
            text: Redacted.make(
              `${text.prefix} ${Redacted.value(message.content.code)}\n\n${text.footer(minutes)}`,
            ),
          }
        }),
      }
    }),
  )
