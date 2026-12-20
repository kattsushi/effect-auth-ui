import type * as Html from "effect/ui/html/Html"
import type { OrganizationFilterProps } from "./organization-filter-props.ts"
import { Select } from "../uicontext/components/FormControls.ts"

export function organizationFilter<Msg>(h: Html.H<Msg>, props: OrganizationFilterProps<Msg>) {
  return Select(h)
    .attr("aria-label", props.label)
    .disabled(props.disabled)
    .value(props.value)
    .on("change", ({ value }) => props.pick(value))
    .children(
      ...props.items.map(({ value, label }) => h.option.attr("value", value).children(label)),
    )
}
