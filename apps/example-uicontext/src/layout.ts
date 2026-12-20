import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import { Tabs } from "./ui/uicontext/components/Tabs.ts"
import * as stylex from "@stylexjs/stylex"

const styles = stylex.create({
  root: { gap: 0 },
  panel: { display: "none" },
  tab: { flexGrow: 1 },
})

export function initializeLayout() {
  const root = document.documentElement
  root.dataset["layout"] = "centered"
  try {
    if (localStorage.getItem("layout") === "full") root.dataset["layout"] = "full"
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

function selectLayout(value: string) {
  document.documentElement.dataset["layout"] = value
  try {
    localStorage.setItem("layout", value)
  } catch {
    // Keep the choice for this page even without storage.
  }
}

let instance = 0

export function mountLayout(root: HTMLElement, spanish: boolean) {
  const label = spanish ? "Diseño" : "Layout"
  const items = [
    { value: "centered", label: spanish ? "Centrado" : "Centered" },
    { value: "full", label: spanish ? "Completo" : "Full" },
  ]
  const Layout = Html.component({
    name: "LayoutSwitcher",
    model: Schema.String,
    message: Schema.String,
    events: Schema.String,
  }).make({
    init: () => document.documentElement.dataset["layout"] ?? "centered",
    update: ($, value) => $.set(value).emit(value),
    view: (h, current) =>
      h.div.style({ display: "grid", gap: "4px", padding: "4px 8px" }).children(
        h.span.style({ fontSize: "0.75rem", fontWeight: "500" }).children(label),
        Tabs(h, {
          label,
          value: current,
          items,
          variant: "segmented",
          onChange: (id) => id,
          style: styles.root,
          tabStyle: styles.tab,
          panelStyle: styles.panel,
          panel: () => undefined,
        }),
      ),
  })

  // Like Theme, the layout tabs are one stop in the vertical menu.
  const menu = root.closest<HTMLElement>('[role="menu"]')
  function navigate(event: KeyboardEvent) {
    if (!menu || !(event.target instanceof HTMLElement)) return
    // The enclosing menu consumes Enter before the tab button can click.
    if (
      event.key === "Enter" &&
      root.contains(event.target) &&
      event.target.matches('[role="tab"]')
    ) {
      event.preventDefault()
      event.stopPropagation()
      event.target.click()
      return
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    const selected = root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!selected) return
    const stops = Array.from(
      menu.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"]), [role="tab"][aria-selected="true"]',
      ),
    )
    const active = root.contains(event.target) ? selected : event.target
    const index = stops.indexOf(active)
    if (index < 0) return
    const next = stops[index + (event.key === "ArrowDown" ? 1 : -1)]
    if (!next || (active !== selected && next !== selected)) return
    event.preventDefault()
    event.stopPropagation()
    next.focus()
  }
  menu?.addEventListener("keydown", navigate, true)
  const fiber = BrowserHost.mount(Layout, {}, root, {
    key: `layout-switcher-${++instance}`,
    head: false,
    onEmit: selectLayout,
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    menu?.removeEventListener("keydown", navigate, true)
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
