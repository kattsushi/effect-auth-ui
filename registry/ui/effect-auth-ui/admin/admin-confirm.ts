import type * as Html from "effect/ui/html/Html"
import { adminButtons } from "./admin-buttons.ts"
import type { AdminButtons, AdminUser } from "./admin-types.ts"

export type AdminMutation =
  | { readonly kind: "grant" | "remove" | "revokeAll"; readonly subjectId: string }
  | { readonly kind: "revoke"; readonly subjectId: string; readonly sessionId: string }

const english = {
  confirmChange: "Confirm change",
  cancel: "Cancel",
  confirm: "Confirm",
  question: (action: string, email: string) => `${action} for ${email}?`,
}

export type ChangeMessages = typeof english

export interface ChangeProps<Msg> {
  readonly messages?: Partial<ChangeMessages>
  readonly model: {
    readonly busy: boolean
    readonly confirm?: AdminMutation | undefined
  }
  readonly actions: {
    readonly request: (mutation: AdminMutation) => Msg
    readonly cancel: Msg
    readonly confirm: Msg
  }
  readonly controls?: AdminButtons<Msg>
}

export function changeControls<Msg>(
  h: Html.H<Msg>,
  props: ChangeProps<Msg>,
  user: Pick<AdminUser, "subjectId" | "email">,
) {
  const text = { ...english, ...props.messages }
  const { model, actions, controls } = props
  const { subjectId } = user
  const { primary, secondary } = controls ?? adminButtons(h)
  const button = secondary.attr("type", "button")
  const disabled = model.busy || !!model.confirm
  const change = (label: string, mutation: AdminMutation, context = "") => {
    const pending = model.confirm
    if (
      pending?.subjectId !== subjectId ||
      pending.kind !== mutation.kind ||
      (mutation.kind === "revoke" &&
        (pending.kind !== "revoke" || mutation.sessionId !== pending.sessionId))
    ) {
      return button.disabled(disabled).on("click", actions.request(mutation)).children(label)
    }
    return h.div
      .class("admin-confirm")
      .attr("role", "group")
      .attr("aria-label", text.confirmChange)
      .children(
        h.p.attr("role", "alert").children(text.question(label + context, user.email)),
        button.disabled(model.busy).on("click", actions.cancel).children(text.cancel),
        primary
          .attr("type", "button")
          .disabled(model.busy)
          .on("click", actions.confirm)
          .children(text.confirm),
      )
  }
  return { button, disabled, change }
}
