import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"

const english = {
  title: (subjectId: string) => `Roles for ${subjectId}`,
  hint: "Roles combine permissions. Ownership is managed separately.",
  unavailable: "You cannot save changes because these roles are unavailable:",
  empty: "No roles are available.",
  cancel: "Cancel",
  save: "Save roles",
}

export interface OrganizationRolesProps<Msg> {
  readonly messages?: Readonly<Partial<typeof english>> | undefined

  readonly model: {
    readonly busy: boolean
    readonly member: {
      readonly subjectId: string
      readonly roles: ReadonlyArray<string>
      readonly canEditRoles?: boolean
    }
    readonly availableRoles: ReadonlyArray<string>
    readonly selectedRoles: ReadonlyArray<string>
  }
  readonly actions: {
    readonly toggle: (role: string, checked: boolean) => Msg
    readonly save: Msg
    readonly cancel: Msg
  }
}

export function OrganizationRoles<Msg>(
  h: Html.H<Msg>,
  { model, actions, messages }: OrganizationRolesProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary, secondary } = organizationButtons(h)
  const { member, availableRoles, selectedRoles } = model
  const unavailable = [...new Set([...member.roles, ...selectedRoles])].filter(
    (role) => !availableRoles.includes(role),
  )
  const disabled =
    model.busy ||
    member.canEditRoles === false ||
    unavailable.length > 0 ||
    availableRoles.length === 0
  return h.section.class("org-roles").children(
    h.fieldset.children(
      h.legend(copy.title(member.subjectId)),
      h.p(copy.hint),
      unavailable.length > 0 &&
        h.div
          .class("org-unavailable")
          .children(
            h.p.attr("role", "alert").children(copy.unavailable),
            h.ul(...unavailable.map((role) => h.li.key(role).children(role))),
          ),
      availableRoles.length === 0 && h.p(copy.empty),
      ...availableRoles.map((role) =>
        h.label.key(role).children(
          h.input
            .attr("type", "checkbox")
            .checked(selectedRoles.includes(role))
            .disabled(disabled)
            .on("change", ({ checked }) => actions.toggle(role, checked)),
          role,
        ),
      ),
    ),
    h.div
      .class("org-actions")
      .children(
        secondary
          .attr("type", "button")
          .disabled(model.busy)
          .on("click", actions.cancel)
          .children(copy.cancel),
        primary
          .attr("type", "button")
          .disabled(disabled)
          .on("click", actions.save)
          .children(copy.save),
      ),
  )
}
