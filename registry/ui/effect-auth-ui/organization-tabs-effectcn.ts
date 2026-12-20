import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as UiSchema from "effect/ui/UiSchema"
import * as Tabs from "effect/ui/kit/Tabs"
import { TabsIndicator, TabsList, TabsPanel, TabsRoot, TabsTab } from "#ui/tabs"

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
      Tabs.Tabs(h, {
        props: { value: model.current, tabs: items, keepMounted: true },
        onEmit: { Selected: ({ value }) => Message.Pick({ id: value }) },
        view: (tabs) =>
          TabsRoot(h, tabs, { class: "min-w-0" }).children(
            TabsList(h, tabs, { variant: "segmented", class: "max-w-full flex-wrap" })
              .attr("aria-label", options.label)
              .children(
                items.map(({ value, label }) =>
                  TabsTab(h, tabs, { value, class: "max-w-full gap-1 px-2" }).children(
                    sectionIcon(h, value),
                    h.span.class("truncate").children(label),
                  ),
                ),
                TabsIndicator(h, tabs),
              ),
            items.map(({ value }) =>
              TabsPanel(h, tabs, { value })
                ?.key(value === model.current ? "shared-panel" : `inactive:${value}`)
                .children(value === model.current && h.div.attr("data-organization-panel", "")),
            ),
          ),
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

/* Lucide Static 1.28.0 — ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
*/
function sectionIcon<Msg>(h: Html.H<Msg>, id: string) {
  const svg = h.svg.attrs({
    "aria-hidden": "true",
    width: "18",
    height: "18",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  })
  switch (id) {
    case "settings":
      return svg.children(
        h.path.attrs({ d: "M14 17H5" }),
        h.path.attrs({ d: "M19 7h-9" }),
        h.circle.attrs({ cx: "17", cy: "17", r: "3" }),
        h.circle.attrs({ cx: "7", cy: "7", r: "3" }),
      )
    case "roles":
      return svg.children(
        h.path.attrs({
          d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
        }),
        h.path.attrs({ d: "m9 12 2 2 4-4" }),
      )
    case "people":
      return svg.children(
        h.path.attrs({ d: "M18 21a8 8 0 0 0-16 0" }),
        h.circle.attrs({ cx: "10", cy: "8", r: "5" }),
        h.path.attrs({ d: "M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" }),
      )
    default:
      return undefined
  }
}
