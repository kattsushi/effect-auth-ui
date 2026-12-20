import type * as Html from "effect/ui/html/Html"
import type { OrganizationFilterProps } from "./organization-filter-props.ts"
import * as Select from "effect/ui/kit/Select"
import {
  SelectLabel,
  SelectTrigger,
  SelectValue,
  SelectIcon,
  SelectPositioner,
  SelectPopup,
  SelectItem,
  SelectItemText,
  SelectItemIndicator,
} from "#ui/select"

export function organizationFilter<Msg>(h: Html.H<Msg>, props: OrganizationFilterProps<Msg>) {
  const { id, items, disabled, open, value, label, setOpen, pick } = props
  return Select.Select(h, {
    key: id,
    props: { open, value, items, disabled, placeholder: items[0]?.label },
    onEmit: {
      RequestedOpen: () => setOpen(true),
      RequestedClose: () => setOpen(false),
      Picked: ({ value }) => (typeof value === "string" ? pick(value) : undefined),
      Settled: () => undefined,
    },
    view: (select) =>
      h.div
        .class("flex-1 basis-36")
        .children(
          SelectLabel(h, select, { class: "sr-only" }).children(label),
          SelectTrigger(h, select, { class: "w-full min-w-0" }).children(
            SelectValue(h, select),
            SelectIcon(h, select),
          ),
          SelectPositioner(h, select).children(
            SelectPopup(h, select).children(
              items.map(({ value, label }) =>
                SelectItem(h, select, { value }).children(
                  SelectItemText(h, select).children(label),
                  SelectItemIndicator(h, select, { value }),
                ),
              ),
            ),
          ),
        ),
  })
}
