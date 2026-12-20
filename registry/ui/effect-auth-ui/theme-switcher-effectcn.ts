import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as Tabs from "effect/ui/kit/Tabs"
import { TabsIndicator, TabsList, TabsRoot, TabsTab } from "#ui/tabs"

let instance = 0

export function mountThemeSwitcher(
  root: HTMLElement,
  options: { value: string; spanish?: boolean; onChange: (id: string) => void },
): () => void {
  const { spanish, value: initial, onChange } = options
  const label = spanish ? "Tema" : "Theme"
  const items = [
    { value: "system", label: spanish ? "Sistema" : "System" },
    { value: "light", label: spanish ? "Claro" : "Light" },
    { value: "dark", label: spanish ? "Oscuro" : "Dark" },
  ]
  const Switcher = Html.component({
    name: "ThemeSwitcher",
    model: Schema.String,
    message: Schema.String,
    events: Schema.String,
  }).make({
    init: () => (items.some((item) => item.value === initial) ? initial : "system"),
    update: ($, value) => $.set(value).emit(value),
    view: (h, current) =>
      h.div
        .style({
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "4px 8px",
          justifyContent: "space-between",
        })
        .children(
          h.span
            .style({ display: "inline-flex", alignItems: "center", gap: "8px" })
            .children(themeIcon(h, "palette"), label),
          Tabs.Tabs(h, {
            props: { value: current, tabs: items, activateOnFocus: true },
            onEmit: { Selected: ({ value }) => value },
            view: (tabs) =>
              TabsRoot(h, tabs, { class: "ml-auto w-fit shrink-0" }).children(
                TabsList(h, tabs, {
                  variant: "segmented",
                  class: "h-6 gap-0 p-0.5 pointer-coarse:h-9",
                })
                  .attr("aria-label", label)
                  .children(
                    items.map(({ value, label }) =>
                      TabsTab(h, tabs, { value, class: "size-5! p-0 pointer-coarse:size-8!" })
                        .attrs({ "aria-label": label, title: label })
                        .children(themeIcon(h, value)),
                    ),
                    TabsIndicator(h, tabs),
                  ),
              ),
          }),
        ),
  })
  // The horizontal tabs are a single stop in a vertical account menu.
  const menu = root.closest<HTMLElement>('[role="menu"]')
  function navigate(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    if (!menu || !(event.target instanceof HTMLElement) || !menu.contains(event.target)) return
    const selected = root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!selected) return
    const stops = [
      ...menu.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]), [role="tab"][aria-selected="true"]',
      ),
    ]
    const active = root.contains(event.target) ? selected : event.target
    const index = stops.findIndex((item) => item === active)
    if (index < 0) return
    const step = event.key === "ArrowUp" ? -1 : 1
    const next = stops[(index + step + stops.length) % stops.length]
    if (active !== selected && next !== selected) return
    event.preventDefault()
    event.stopPropagation()
    next?.focus()
  }
  if (menu) window.addEventListener("keydown", navigate, true)
  const fiber = BrowserHost.mount(Switcher, {}, root, {
    key: `theme-switcher-${++instance}`,
    head: false,
    onEmit: onChange,
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    window.removeEventListener("keydown", navigate, true)
    Effect.runFork(Fiber.interrupt(fiber))
  }
}

/* Lucide Static 1.28.0 and Lucide React 1.34.0 (Palette) — ISC License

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
function themeIcon<Msg>(h: Html.H<Msg>, id: string) {
  const svg = h.svg.attrs({
    "aria-hidden": "true",
    width: id === "palette" ? "15" : "12",
    height: id === "palette" ? "15" : "12",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  })
  switch (id) {
    case "light":
      return svg.children(
        h.circle.attrs({ cx: "12", cy: "12", r: "4" }),
        h.path.attrs({
          d: "M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41",
        }),
      )
    case "dark":
      return svg.children(
        h.path.attrs({
          d: "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6.5 6.5 0 0 0 8.268 8.268c.344-.215.825-.004.803.401",
        }),
      )
    case "system":
      return svg.children(
        h.rect.attrs({ width: "20", height: "14", x: "2", y: "3", rx: "2" }),
        h.path.attrs({ d: "M12 17v4M8 21h8" }),
      )
    default:
      return svg.children(
        h.path.attrs({
          d: "M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z",
        }),
        [
          ["13.5", "6.5"],
          ["17.5", "10.5"],
          ["6.5", "12.5"],
          ["8.5", "7.5"],
        ].map(([cx, cy]) => h.circle.attrs({ cx, cy, r: ".5", fill: "currentColor" })),
      )
  }
}
