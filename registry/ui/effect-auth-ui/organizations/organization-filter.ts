import type * as Html from "effect/ui/html/Html"

// The standalone membership item must not import the full panel's state.
import type { OrganizationFilterProps } from "./organization-filter-props.ts"

export function organizationFilter<Msg>(h: Html.H<Msg>, props: OrganizationFilterProps<Msg>) {
  return h.select
    .attr("aria-label", props.label)
    .disabled(props.disabled)
    .value(props.value)
    .on("change", ({ value }) => props.pick(value))
    .children(
      ...props.items.map(({ value, label }) => h.option.attr("value", value).children(label)),
    )
}
