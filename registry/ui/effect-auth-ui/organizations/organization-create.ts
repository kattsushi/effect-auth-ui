import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import {
  organizationForm,
  organizationModal,
  type OrganizationDisclosure,
} from "./organization-dialog.ts"
import { organizationInput } from "./organization-input.ts"

const english = {
  create: "Create organization",
  name: "Organization name",
  slug: "URL slug (optional)",
  hint: "Use lowercase letters or numbers separated by single hyphens.",
}

export interface OrganizationCreateProps<Msg> {
  readonly disclosure?: OrganizationDisclosure<Msg> | undefined
  readonly messages?: Readonly<Partial<typeof english>> | undefined

  readonly model: {
    readonly busy: boolean
    readonly name: string
    readonly slug: string
  }
  readonly actions: {
    readonly name: (value: string) => Msg
    readonly slug: (value: string) => Msg
    readonly create: Msg
  }
}

export function OrganizationCreate<Msg>(
  h: Html.H<Msg>,
  { model, actions, disclosure, messages }: OrganizationCreateProps<Msg>,
) {
  const copy = { ...english, ...messages }
  const { primary } = organizationButtons(h)
  const input = organizationInput(h).disabled(model.busy)
  const form = h.form
    .class(disclosure ? "" : "org-create")
    .attr("aria-label", copy.create)
    .on("submit", actions.create)
    .on("keydown", ({ key, composing }) =>
      !organizationModal && key === "Escape" && !composing ? disclosure?.toggle : undefined,
    )
    .children(
      (!disclosure || !organizationModal) && h.h2(copy.create),
      h.label(
        copy.name,
        (disclosure ? input.ref(disclosure.firstField) : input)
          .attrs({ type: "text", maxlength: "120", required: "" })
          .value(model.name)
          .on("input", ({ value }) => actions.name(value)),
      ),
      h.label(
        copy.slug,
        input
          .attrs({ type: "text", maxlength: "63", pattern: "[a-z0-9]+(?:-[a-z0-9]+)*" })
          .value(model.slug)
          .on("input", ({ value }) => actions.slug(value)),
      ),
      h.p(copy.hint),
      h.footer(
        primary
          .attr("type", "submit")
          .disabled(model.busy || !model.name.trim())
          .children(copy.create),
      ),
    )
  return disclosure
    ? h.section
        .class("org-create")
        .children(organizationForm(h, disclosure, copy.create, model.busy, form))
    : form
}
