import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as Tabs from "effect/ui/kit/Tabs"
import { TabsIndicator, TabsLink, TabsList, TabsPanel, TabsRoot } from "#ui/tabs"

let instance = 0

export function mountSettings(
  root: HTMLElement,
  options: {
    label: string
    current: string
    onPick?: (href: string) => void
    items: ReadonlyArray<{ id: string; label: string; href: string }>
  },
): () => void {
  const items = options.items.map(({ id, label, href }) => ({ value: id, label, href }))
  const Settings = Html.component({
    name: "Settings",
    model: Schema.Struct({}),
    message: Schema.String,
    events: Schema.String,
  }).make({
    init: () => ({}),
    update: ($, id) => $.emit(id),
    view: (h) =>
      Tabs.Tabs(h, {
        props: { value: options.current, tabs: items },
        onEmit: { Selected: ({ value }) => value },
        view: (tabs) =>
          TabsRoot(h, tabs, { class: "min-w-0 gap-0" }).children(
            TabsList(h, tabs, { variant: "segmented", class: "max-w-full flex-wrap" })
              .attr("aria-label", options.label)
              .children(
                items.map(({ value, label, href }) =>
                  TabsLink(h, tabs, {
                    value,
                    href,
                    follow: !options.onPick,
                    class: "max-w-full gap-1 px-2",
                  }).children(sectionIcon(h, value), h.span.class("truncate").children(label)),
                ),
                TabsIndicator(h, tabs),
              ),
            TabsPanel(h, tabs, { value: options.current })?.attrs({
              "aria-owns": root.nextElementSibling?.id || undefined,
            }),
          ),
      }),
  })
  const fiber = BrowserHost.mount(Settings, {}, root, {
    key: `settings-${++instance}`,
    head: false,
    onEmit(id) {
      const item = options.items.find((item) => item.id === id)
      if (item) options.onPick?.(item.href)
    },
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
    case "security":
      return svg.children(
        h.path.attrs({
          d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
        }),
        h.path.attrs({ d: "m9 12 2 2 4-4" }),
      )
    case "organizations":
      return svg.children(
        h.path.attrs({ d: "M10 12h4" }),
        h.path.attrs({ d: "M10 8h4" }),
        h.path.attrs({ d: "M14 21v-3a2 2 0 0 0-4 0v3" }),
        h.path.attrs({
          d: "M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2",
        }),
        h.path.attrs({ d: "M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" }),
      )
    case "sessions":
      return svg.children(
        h.path.attrs({
          d: "M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z",
        }),
        h.path.attrs({ d: "M20.054 15.987H3.946" }),
      )
    case "members":
      return svg.children(
        h.path.attrs({ d: "M18 21a8 8 0 0 0-16 0" }),
        h.circle.attrs({ cx: "10", cy: "8", r: "5" }),
        h.path.attrs({ d: "M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" }),
      )
    default:
      return svg.children(
        h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
        h.path.attrs({ d: "M20 21a8 8 0 0 0-16 0" }),
      )
  }
}
