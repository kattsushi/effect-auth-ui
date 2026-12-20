import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import { Tabs } from "../uicontext/components/Tabs.ts"
import * as stylex from "@stylexjs/stylex"

// Keep the tab text as its accessible name. Draw the icons with the current foreground color.
const styles = stylex.create({
  root: { gap: 0 },
  panel: { display: "none" },
  icon: {
    display: "inline-grid",
    gridTemplateColumns: "100%",
    justifyContent: "start",
    justifyItems: "center",
    overflow: "hidden",
    paddingInline: 0,
    width: 32,
    fontSize: 0,
    gap: 0,
    "--theme-icon": {
      default:
        'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2020%2020%22%3E%3Cpath%20d%3D%22M14%2010a4%204%200%201%201-8%200%204%204%200%201%201%208%200M10%201v2m0%2014v2M1%2010h2m14%200h2M4%204l1%201m10%2010%201%201M4%2016l1-1M15%205l1-1%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22/%3E%3C/svg%3E")',
      ":first-of-type":
        'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2020%2020%22%3E%3Cpath%20d%3D%22M2%203h16v11H2zM10%2014v3M6%2017h8%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22/%3E%3C/svg%3E")',
      ":last-of-type":
        'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2020%2020%22%3E%3Cpath%20d%3D%22M17%2012A8%208%200%200%201%208%202a8%208%200%201%200%209%2010Z%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22/%3E%3C/svg%3E")',
    },
    "::before": {
      content: '""',
      width: 16,
      height: 16,
      backgroundColor: "currentColor",
      maskSize: "contain",
      maskRepeat: "no-repeat",
      maskImage: "var(--theme-icon)",
    },
  },
})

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
    update: ($, value) => (value === $.model ? $.model : $.set(value).emit(value)),
    view: (h, current) =>
      h.div
        // UiContext exposes manual activation only. Follow keyboard focus
        // for this preference, without changing activation for page tabs.
        .on("focusin", () => {
          const focused = root.ownerDocument.activeElement
          if (!focused?.matches('[role="tab"]:focus-visible')) return undefined
          const index = Array.from(root.querySelectorAll('[role="tab"]')).indexOf(focused)
          return items[index]?.value
        })
        .style({
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "4px 8px",
          fontSize: "14px",
          justifyContent: "space-between",
        })
        .children(
          h.span
            .style({ display: "inline-flex", alignItems: "center", gap: "8px" })
            .children(paletteIcon(h), label),
          Tabs(h, {
            label,
            value: current,
            items,
            variant: "pills",
            onChange: (id) => id,
            style: styles.root,
            tabStyle: styles.icon,
            panelStyle: styles.panel,
            panel: () => undefined,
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
function paletteIcon<Msg>(h: Html.H<Msg>) {
  const svg = h.svg.attrs({
    "aria-hidden": "true",
    width: "14",
    height: "14",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  })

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
