import type * as Html from "effect/ui/html/Html"
import type { AdminTabsProps } from "./admin-types.ts"
import { Tabs } from "../uicontext/components/Tabs.ts"

export function adminTabs<Msg>(h: Html.H<Msg>, options: AdminTabsProps<Msg>) {
  return Tabs(h, { ...options, variant: "segmented" })
}
