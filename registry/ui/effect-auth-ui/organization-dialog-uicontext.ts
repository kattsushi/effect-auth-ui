import type * as Html from "effect/ui/html/Html"

import { organizationButtons } from "./organization-buttons.ts"
import type * as View from "effect/ui/View"

export interface OrganizationDisclosure<Msg> {
  readonly cancel: string
  readonly expanded: boolean
  readonly trigger: ReturnType<typeof Html.ref<"button">>
  readonly firstField: ReturnType<typeof Html.ref<"input">>
  readonly toggle: Msg
  readonly notice?: string
}

export const organizationModal = false

export function organizationForm<Msg>(
  h: Html.H<Msg>,
  disclosure: OrganizationDisclosure<Msg>,
  title: string,
  busy: boolean,
  form: View.Content<Msg> | { withCancel: (cancel: View.Content<Msg>) => View.Content<Msg> },
) {
  const { secondary } = organizationButtons(h)
  const toggle = secondary
    .ref(disclosure.trigger)
    .attr("type", "button")
    .attr("aria-expanded", disclosure.expanded ? "true" : "false")
    .disabled(busy)
    .on("click", disclosure.toggle)
    .children(disclosure.expanded ? disclosure.cancel : title)
  const wrapper = h.div.class("org-disclosure")
  if ("withCancel" in form)
    return wrapper.children(disclosure.expanded ? form.withCancel(toggle) : toggle)
  return wrapper.children(toggle, disclosure.expanded && form)
}
