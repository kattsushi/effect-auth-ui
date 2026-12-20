import { Card, CardContent } from "#ui/card"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as RadioGroup from "effect/ui/kit/RadioGroup"
import {
  RadioGroupRoot,
  RadioGroupLabel,
  RadioGroupLegend,
  RadioGroupRadio,
  RadioGroupIndicator,
} from "#ui/radio-group"

/** Install once in a browser, before mounting account controls. */
export function initializeTheme() {
  const root = document.documentElement
  const system = matchMedia("(prefers-color-scheme: dark)")
  try {
    const saved = localStorage.getItem("theme")
    if (saved === "dark" || saved === "light") root.dataset["preference"] = saved
  } catch {
    // A preference is optional when storage is unavailable.
  }
  const apply = () => {
    const fallback = system.matches ? "dark" : "light"
    const scheme = root.dataset["preference"] ?? fallback
    root.style.colorScheme = scheme
    root.classList.toggle("dark", scheme === "dark")
  }
  apply()
  system.addEventListener("change", apply)
  root.addEventListener("themechange", apply)
  return () => {
    system.removeEventListener("change", apply)
    root.removeEventListener("themechange", apply)
  }
}

const preference = () => document.documentElement.dataset["preference"] ?? "system"

function themeLabels(spanish: boolean) {
  return spanish
    ? { light: "Claro", dark: "Oscuro", system: "Sistema" }
    : { light: "Light", dark: "Dark", system: "System" }
}

export function themeItems(spanish: boolean) {
  const labels = themeLabels(spanish)
  const current = preference()
  const suffix = spanish ? " (actual)" : " (current)"
  return Object.entries(labels).map(([id, label]) => ({
    id,
    label: (spanish ? "Tema: " : "Theme: ") + label + (id === current ? suffix : ""),
  }))
}

export function selectTheme(id: string) {
  const root = document.documentElement
  if (id !== "light" && id !== "dark" && id !== "system") return false
  if (id === "system") delete root.dataset["preference"]
  else root.dataset["preference"] = id
  root.dispatchEvent(new Event("themechange"))
  try {
    localStorage.setItem("theme", id)
  } catch {
    // Keep the selected theme for this page even without storage.
  }
  return true
}

function themePreview<Msg>(h: Html.H<Msg>, id: string) {
  // Two halves of one settings screen let System show both palettes.
  const leftDark = id === "dark"
  const rightDark = id !== "light"
  return h.svg
    .attrs({ "aria-hidden": "true", viewBox: "0 0 160 84" })
    .style({ display: "block", width: "100%", height: "auto", borderRadius: "6px" })
    .children(
      h.path.attrs({ d: "M0 0h80v84H0z", fill: leftDark ? "#27272a" : "#e4e4e7" }),
      h.path.attrs({ d: "M80 0h80v84H80z", fill: rightDark ? "#27272a" : "#e4e4e7" }),
      h.path.attrs({ d: "M46 9h34v66H46z", fill: leftDark ? "#18181b" : "#fff" }),
      h.path.attrs({ d: "M80 9h71v66H80z", fill: rightDark ? "#18181b" : "#fff" }),
      h.path.attrs({
        d: "M10 16h23M10 30h18M10 40h24M10 50h15M56 20h20",
        stroke: leftDark ? "#a1a1aa" : "#71717a",
        "stroke-width": "4",
        "stroke-linecap": "round",
      }),
      h.path.attrs({
        d: "M56 34h82M56 44h57",
        stroke: "#a1a1aa",
        "stroke-width": "4",
        "stroke-linecap": "round",
      }),
      h.rect.attrs({
        x: "113",
        y: "56",
        width: "27",
        height: "10",
        rx: "3",
        fill: rightDark ? "#fafafa" : "#27272a",
      }),
    )
}

let instance = 0

export function mountAppearance(
  container: HTMLElement,
  spanish: boolean,
  onSelect: (id: string) => void = selectTheme,
): () => void {
  const root = container.ownerDocument.documentElement
  const labels = themeLabels(spanish)
  const Appearance = Html.component({
    name: "Appearance",
    props: Schema.Struct({ current: Schema.String }),
    model: Schema.Struct({}),
    message: Schema.String,
    events: Schema.String,
  }).make({
    init: () => ({}),
    update: ($, id) => $.emit(id),
    view: (h) => {
      const title = h.h2(spanish ? "Apariencia" : "Appearance")
      const theme = spanish ? "Tema" : "Theme"
      const icons = {
        system: "M2 3h16v11H2zM10 14v3M6 17h8",
        light:
          "M14 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0M10 1v2m0 14v2M1 10h2m14 0h2M4 4l1 1m10 10 1 1M4 16l1-1M15 5l1-1",
        dark: "M17 12A8 8 0 0 1 8 2a8 8 0 1 0 9 10Z",
      }
      const items = (["system", "light", "dark"] as const).map((value) => ({
        value,
        label: labels[value],
      }))
      const group = RadioGroup.RadioGroup(h, {
        props: { value: h.props.current, items },
        onEmit: { Picked: ({ value }) => value },
        view: (radios) =>
          RadioGroupRoot(h, radios, { class: "gap-3" })
            .attr("aria-label", theme)
            .style({ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 8rem), 1fr))" })
            .children(
              items.map(({ value: id, label }) =>
                RadioGroupLabel(h, {
                  class:
                    "grid min-w-0 gap-2.5 rounded-md border p-2.5 has-[[data-checked]]:border-current",
                }).children(
                  h.span.class("flex min-w-0 items-center gap-1.5 wrap-anywhere").children(
                    h.svg
                      .attrs({
                        "aria-hidden": "true",
                        viewBox: "0 0 20 20",
                        width: "16",
                        height: "16",
                        fill: "none",
                        stroke: "currentColor",
                        "stroke-width": "1.6",
                        "stroke-linecap": "round",
                        "stroke-linejoin": "round",
                      })
                      .children(h.path.attr("d", icons[id])),
                    label,
                    RadioGroupRadio(h, radios, { value: id, class: "ms-auto" }).children(
                      RadioGroupIndicator(h, radios, { value: id }),
                    ),
                  ),
                  themePreview(h, id),
                ),
              ),
            ),
      })
      return h.section
        .class("appearance")
        .children(
          title,
          Card(h).children(
            CardContent(h, { class: "grid gap-3" }).children(
              RadioGroupLegend(h).children(theme),
              group,
            ),
          ),
        )
    },
  })
  const fiber = Effect.gen(function* () {
    const app = yield* BrowserHost.mountEffect(Appearance, { current: preference() }, container, {
      key: `appearance-${++instance}`,
      head: false,
      onEmit: onSelect,
    })
    const sync = () => app.setProps({ current: preference() })
    root.addEventListener("themechange", sync)
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => root.removeEventListener("themechange", sync)),
    )
    return yield* Effect.never
  }).pipe(Effect.scoped, Effect.runFork)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
