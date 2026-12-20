import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as View from "effect/ui/View"
import * as Menu from "effect/ui/kit/Menu"
import { Button } from "../uicontext/components/Button.ts"
import { Avatar } from "../uicontext/components/Glyph.ts"
import {
  itemsOf,
  MenuLogic,
  MenuMessage,
  menuPopupStyle,
  menuRows,
  type MenuEntry,
} from "../uicontext/components/Menu.ts"
import { motionStyles } from "../uicontext/components/Motion.ts"
import { sx } from "../uicontext/components/Sx.ts"
import { iconPaths } from "../uicontext/components/icons/paths.ts"

let instance = 0
const truncate = {
  minWidth: "0",
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
}

function icon<Msg>(h: Html.H<Msg>, d: string) {
  return h.svg
    .attrs({
      "aria-hidden": "true",
      width: "16",
      height: "16",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.75",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
    .style({ flexShrink: "0" })
    .children(h.path.attrs({ d }))
}

export function mountOrganizationSelector(
  root: HTMLElement,
  options: {
    label: string
    current?: string
    items: ReadonlyArray<{ id: string; label: string }>
    onPick: (id: string) => void
  },
): () => void {
  const { label, current, onPick } = options
  const choices =
    current === undefined
      ? options.items
      : [
          ...options.items.filter(({ id }) => id === "manage"),
          ...options.items.filter(({ id }) => id !== current && id !== "manage" && id !== "create"),
          ...options.items.filter(({ id }) => id === "create"),
        ]
  const entries: MenuEntry[] = []
  for (const [index, { id, label }] of choices.entries()) {
    if (
      current !== undefined &&
      index > 0 &&
      (choices[index - 1]?.id === "manage" || id === "create")
    )
      entries.push({ _tag: "Separator" })
    entries.push({
      _tag: "Item",
      value: id,
      label,
      glyph:
        id === "manage" || id === "create"
          ? undefined
          : { _tag: "Person", id, name: label, agent: false, app: id !== "personal" },
    })
  }
  const identity = <Msg>(h: Html.H<Msg>) => [
    Avatar(h, { id: current ?? label, name: label, app: current !== "personal" }, 24),
    h.span.style(truncate).children(label),
  ]

  const OrganizationSelector = Html.component(MenuLogic).make({
    view: (h, model) =>
      Menu.Menu(h, {
        props: {
          open: model.open,
          items: itemsOf(entries),
          disabled: entries.length === 0,
          align: "end",
          sideOffset: 4,
        },
        onEmit: {
          RequestedOpen: () => MenuMessage.RequestedOpenMenu(),
          RequestedClose: () => MenuMessage.RequestedCloseMenu(),
          Picked: ({ value, checked }) => MenuMessage.PickedMenuItem({ value, checked }),
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined,
        },
        view: (menu) =>
          h.div(
            menu
              .trigger({ element: Button(h, { emphasis: "outline" }) })
              .attr("aria-label", label)
              .style({ maxWidth: "100%", minHeight: "40px", gap: "8px", paddingInline: "8px" })
              .children(identity(h), icon(h, iconPaths.chevronDown)),
            menu
              .positioner(h.div)
              .attrs(sx(menuPopupStyle.positioner))
              .children(
                menu
                  .popup(h.div)
                  .attrs(sx(motionStyles.popup, menuPopupStyle.popup))
                  .children(
                    current !== undefined &&
                      h.div
                        .style({
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "10px",
                        })
                        .children(identity(h)),
                    (menu.mounted || model.open) &&
                      menuRows(
                        h,
                        {
                          ...menu,
                          item: (item) =>
                            menu.item({
                              ...item,
                              element:
                                item.element instanceof Html.Element
                                  ? View.withContent(item.element, [
                                      item.value === "manage"
                                        ? icon(h, iconPaths.settings)
                                        : item.value === "create"
                                          ? icon(h, iconPaths.plus)
                                          : undefined,
                                    ])
                                  : item.element,
                            }),
                        },
                        entries,
                        {
                          submenu: model.submenu,
                          pick: (value, checked) => MenuMessage.PickedMenuItem({ value, checked }),
                          openSubmenu: (value) => MenuMessage.RequestedOpenSubmenu({ value }),
                          closeSubmenu: (value) => MenuMessage.RequestedCloseSubmenu({ value }),
                        },
                      ),
                  ),
              ),
          ),
      }),
  })
  const fiber = BrowserHost.mount(OrganizationSelector, { label, entries }, root, {
    key: `organization-selector-${++instance}`,
    head: false,
    onEmit: (event) => {
      if (event._tag === "RequestedPick") onPick(event.value)
    },
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
