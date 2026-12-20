import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"

const english = {
  title: "Email verification",
  verify: "Verify email",
  code: "Verification code",
  cancel: "Cancel",
  request: "Send verification code",
}

export interface EmailVerificationProps<Msg> {
  readonly messages?: Readonly<Partial<typeof english>> | undefined

  readonly model: {
    readonly busy: boolean
    readonly email: string
    readonly awaitingCode: boolean
  }
  readonly actions: {
    readonly request: Msg
    readonly complete: Msg
    readonly cancel: Msg
  }
}

export function EmailVerification<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages }: EmailVerificationProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  return h.section.class("org-verification").children(
    h.h2(copy.title),
    h.p(model.email),
    model.awaitingCode
      ? h.form
          .attr("aria-label", copy.verify)
          .on("submit", actions.complete)
          .children(
            h.label(
              copy.code,
              h.input
                .attrs({
                  id: "eau-verification-code",
                  type: "text",
                  autocomplete: "one-time-code",
                  required: "",
                })
                .disabled(model.busy),
            ),
            h.footer
              .class("org-actions")
              .children(
                primary.attr("type", "submit").disabled(model.busy).children(copy.verify),
                secondary
                  .attr("type", "button")
                  .disabled(model.busy)
                  .on("click", actions.cancel)
                  .children(copy.cancel),
              ),
          )
      : h.footer(
          primary
            .attr("type", "button")
            .disabled(model.busy || !model.email)
            .on("click", actions.request)
            .children(copy.request),
        ),
  )
}
