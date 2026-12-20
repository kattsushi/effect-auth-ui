import type { EmailDelivery, Schema as AuthSchema } from "@yielded/auth"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as AccountServer from "../account/mail.ts"
import type * as Organizations from "@effect-auth-ui/organizations"

type InvitationText = {
  readonly subject: string
  readonly text: (organizationName: string) => string
}
export type Options = {
  readonly defaultLocale?: string
  readonly recipientLocale?: (
    email: AuthSchema.Email,
  ) => Effect.Effect<string | undefined, { readonly _tag: string }>
  readonly messages?: Partial<Record<AccountServer.MailLanguage, InvitationText>>
}

const defaults: Record<AccountServer.MailLanguage, InvitationText> = {
  en: {
    subject: "Organization invitation",
    text: (name) =>
      `You have been invited to ${name}. Sign in and open Organizations to review your invitation.`,
  },
  es: {
    subject: "Invitación a una organización",
    text: (name) =>
      `Te han invitado a ${name}. Inicia sesión y abre Organizaciones para revisar la invitación.`,
  },
}

export const message = Effect.fnUntraced(function* (
  to: AuthSchema.Email,
  organizationName: string,
  { defaultLocale, recipientLocale, messages }: Options = {},
): Effect.fn.Return<EmailDelivery.EmailMessage> {
  const locale = recipientLocale
    ? yield* Effect.suspend(() => recipientLocale(to)).pipe(Effect.orElseSucceed(() => undefined))
    : undefined
  const language =
    AccountServer.mailLanguage(locale) ?? AccountServer.mailLanguage(defaultLocale) ?? "en"
  const copy = messages?.[language] ?? defaults[language]
  return {
    to,
    subject: copy.subject,
    text: Redacted.make(copy.text(organizationName)),
  } satisfies EmailDelivery.EmailMessage
})

/** Supply this callback to OrganizationsHttp.routes. A failed send never retries the invitation. */
export const notify =
  (delivery: EmailDelivery.EmailDelivery["Service"], options?: Options) =>
  (invitation: Pick<Organizations.Invitation, "email" | "organizationName">) =>
    message(invitation.email, invitation.organizationName, options).pipe(
      Effect.flatMap((mail) => delivery.send(mail)),
      Effect.match({
        onSuccess: () => "accepted" as const,
        onFailure: (error) =>
          error._tag === "EmailNotAccepted" ? ("rejected" as const) : ("unknown" as const),
      }),
    )
