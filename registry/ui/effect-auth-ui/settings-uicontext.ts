import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Schema from "effect/Schema"
import * as Html from "effect/ui/html/Html"
import { Tabs } from "../uicontext/components/Tabs.ts"
import { iconPaths } from "../uicontext/components/icons/paths.ts"
import * as stylex from "@stylexjs/stylex"

// The host provides the page content and the spacing below the tab row.
const styles = stylex.create({ root: { gap: 0 } })

const sectionIcons = new Map([
  ["account", iconPaths.person],
  ["security", iconPaths.lock],
  ["organizations", iconPaths.building],
  ["sessions", iconPaths.clock],
  ["members", iconPaths.people],
])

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
  // UiContext provides a text-only, aria-hidden glyph slot. Reserve it only for known sections.
  const items = options.items.map(({ id, label }) => ({
    value: id,
    label,
    glyph: sectionIcons.has(id) ? "" : undefined,
  }))
  const Settings = Html.component({
    name: "Settings",
    model: Schema.Struct({}),
    message: Schema.String,
    events: Schema.String,
  }).make({
    init: () => ({}),
    update: ($, id) => $.emit(id),
    view: (h) =>
      Tabs(h, {
        label: options.label,
        value: options.current,
        items,
        variant: "pills",
        style: styles.root,
        onChange: (id) => id,
        panel: () => undefined,
      }),
  })
  const fiber = BrowserHost.mount(Settings, {}, root, {
    key: `settings-${++instance}`,
    head: false,
    onEmit(id) {
      const item = options.items.find((item) => item.id === id)
      if (!item) return
      if (options.onPick) return options.onPick(item.href)
      const view = root.ownerDocument.defaultView
      if (view) view.location.href = item.href
    },
  }).pipe(Layer.launch, Effect.runFork)
  // UiContext owns the panel element; associate the host's separate content after mount.
  const frame = requestAnimationFrame(() => {
    root.querySelectorAll('[role="tab"]').forEach((tab, index) => {
      const glyph = tab.querySelector(':scope > span[aria-hidden="true"]')
      const item = items[index]
      const d = item && sectionIcons.get(item.value)
      if (!glyph || !d) return
      const doc = root.ownerDocument
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
      svg.setAttribute("viewBox", "0 0 24 24")
      svg.setAttribute("aria-hidden", "true")
      svg.setAttribute("width", "16")
      svg.setAttribute("height", "16")
      svg.setAttribute("fill", "none")
      svg.setAttribute("stroke", "currentColor")
      svg.setAttribute("stroke-width", "1.8")
      svg.setAttribute("stroke-linecap", "round")
      svg.setAttribute("stroke-linejoin", "round")
      svg.style.display = "block"
      const path = doc.createElementNS(svg.namespaceURI, "path")
      path.setAttribute("d", d)
      svg.append(path)
      glyph.replaceChildren(svg)
    })
    const id = root.nextElementSibling?.id
    if (id) root.querySelector('[role="tabpanel"]:not([hidden])')?.setAttribute("aria-owns", id)
  })
  return () => {
    cancelAnimationFrame(frame)
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
