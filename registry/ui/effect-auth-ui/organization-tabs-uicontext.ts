import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as UiSchema from "effect/ui/UiSchema"
import { Tabs } from "../uicontext/components/Tabs.ts"

const Message = UiSchema.TaggedEnum({ Pick: { id: Schema.String } })
let instance = 0

export function mountOrganizationTabs(
  root: HTMLElement,
  options: {
    label: string
    current: string
    items: ReadonlyArray<{ id: string; label: string }>
    onPick: (id: string) => void
  },
): () => void {
  const items = options.items.map(({ id, label }) => ({ value: id, label }))
  const OrganizationTabs = Html.component({
    name: "OrganizationTabs",
    model: Schema.Struct({ current: Schema.String }),
    message: Message,
    events: Schema.String,
  }).make({
    init: () => ({ current: options.current }),
    update: {
      Pick: ($, { id }) => $.evolve({ current: id }).emit(id),
    },
    view: (h, model) =>
      Tabs(h, {
        label: options.label,
        value: model.current,
        variant: "pills",
        items,
        onChange: (id) => Message.Pick({ id }),
        panelMode: "shared",
        panel: () => h.div.attr("data-organization-panel", ""),
      }),
  })
  const fiber = BrowserHost.mount(OrganizationTabs, {}, root, {
    key: `organization-tabs-${++instance}`,
    head: false,
    onEmit: options.onPick,
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
