import * as Mount from "effect/ui/Mount"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as View from "effect/ui/View"
import * as Menu from "effect/ui/kit/Menu"
import { Button } from "../uicontext/components/Button.ts"
import { Avatar, NoOne } from "../uicontext/components/Glyph.ts"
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

export function mountUserButton(
  root: HTMLElement,
  options: {
    label: string
    guestLabel?: string
    mountTheme?: (root: HTMLElement) => () => void
    variant?: "icon" | "full"
    user?: { name: string; email: string; image?: string }
    items: ReadonlyArray<{ id: string; label: string }>
    signOut: string
    onPick: (id: string) => void
  },
): () => void {
  const { user, label, onPick } = options
  const full = options.variant === "full"
  const mountTheme = options.mountTheme
  const theme =
    mountTheme &&
    Mount.make("UserButton.Theme", {}, (node: HTMLElement) =>
      Effect.acquireRelease(
        Effect.sync(() => mountTheme(node)),
        (stop) => Effect.sync(stop),
      ).pipe(Effect.andThen(Effect.never)),
    )
  const entries: Array<MenuEntry> = []
  for (const { id, label } of options.items) {
    if (id === "light" && entries.length) entries.push({ _tag: "Separator" })
    entries.push({ _tag: "Item", value: id, label })
  }
  const actionCount = entries.length
  if (user) {
    if (entries.length) entries.push({ _tag: "Separator" })
    entries.push({ _tag: "Item", value: "sign-out", label: options.signOut, tone: "danger" })
  }
  const identity = <Msg>(h: Html.H<Msg>, details: boolean) => [
    user
      ? Avatar(
          h,
          { id: user.email, name: user.name || user.email, image: user.image || undefined },
          36,
        )
      : NoOne(h, label, 32),
    details &&
      h.span
        .style({
          minWidth: "0",
          textAlign: "start",
          display: "grid",
          gap: "2px",
          lineHeight: "1.4",
        })
        .children(
          h.span.style(truncate).children(user?.name || user?.email || options.guestLabel || label),
          user &&
            h.small
              .style({ ...truncate, fontSize: "0.75rem", opacity: "0.75" })
              .children(user.email),
        ),
  ]

  const UserButton = Html.component(MenuLogic).make({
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
              .trigger({
                element: Button(h, { emphasis: full ? "outline" : "ghost", iconOnly: !full }),
              })
              .attr("aria-label", label)
              .style(
                full
                  ? { height: "auto", maxWidth: "100%", padding: "8px", gap: "8px" }
                  : { width: "40px", height: "40px", borderRadius: "50%" },
              )
              .children(identity(h, full), full && icon(h, iconPaths.chevronDown)),
            menu
              .positioner(h.div)
              .attrs(sx(menuPopupStyle.positioner))
              .children(
                menu
                  .popup(h.div)
                  .attrs(sx(motionStyles.popup, menuPopupStyle.popup))
                  .children(
                    h.div
                      .style({
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px",
                      })
                      .children(identity(h, true)),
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
                                      icon(h, icons.get(item.value) ?? iconPaths.person),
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
                      ).flatMap((row, index) =>
                        theme && model.open && index === actionCount
                          ? [h.div.onMount(theme()), row]
                          : [row],
                      ),
                    theme && model.open && !user && h.div.onMount(theme()),
                  ),
              ),
          ),
      }),
  })
  const fiber = BrowserHost.mount(UserButton, { label, entries }, root, {
    key: `user-button-${++instance}`,
    head: false,
    onEmit: (event) => {
      if (event._tag === "RequestedPick") onPick(event.value)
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

const icons = new Map([
  ["login", iconPaths.key],
  ["register", iconPaths.person],
  ["settings", iconPaths.settings],
  ["organizations", iconPaths.building],
  ["admin", iconPaths.lock],
  ["light", iconPaths.sun],
  [
    "dark",
    "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6.5 6.5 0 0 0 8.268 8.268c.344-.215.825-.004.803.401",
  ],
  ["system", iconPaths.monitor],
  ["sign-out", iconPaths.forward],
])
