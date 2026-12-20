import type * as Html from "effect/ui/html/Html"
import type { AdminTabsProps } from "./admin-types.ts"

// The provider-neutral playground keeps both sections visible. Registry installs
// replace this module with the selected provider's Tabs adapter.
export function adminTabs<Msg>(_h: Html.H<Msg>, { panel }: AdminTabsProps<Msg>) {
  return [panel("overview"), panel("sessions")]
}
