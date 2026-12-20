import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as UiSchema from "effect/ui/UiSchema"
import * as Menu from "effect/ui/kit/Menu"

import * as Avatar from "effect/ui/kit/Avatar"
import { AvatarFallback, AvatarRoot } from "#ui/avatar"
import {
  MenuChevron,
  MenuSeparator,
  MenuItem,
  MenuPopup,
  MenuPositioner,
  MenuTrigger,
} from "#ui/menu"

const Message = UiSchema.TaggedEnum({
  Open: {},
  Close: {},
  Pick: { id: Schema.String },
})
let instance = 0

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
  const items = choices.map(({ id, label }) => ({ value: id, label }))

  const OrganizationSelector = Html.component({
    name: "OrganizationSelector",
    model: Schema.Struct({ open: Schema.Boolean }),
    message: Message,
    events: Schema.String,
  }).make({
    init: () => ({ open: false }),
    update: {
      Open: ($) => $.evolve({ open: true }),
      Close: ($) => $.evolve({ open: false }),
      Pick: ($, { id }) => $.evolve({ open: false }).emit(id),
    },
    view: (h, model) =>
      Menu.Menu(h, {
        props: { open: model.open, items, disabled: items.length === 0, align: "end" },
        onEmit: {
          RequestedOpen: () => Message.Open(),
          RequestedClose: () => Message.Close(),
          Picked: ({ value }) => Message.Pick({ id: value }),
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined,
        },
        view: (menu) =>
          h.div(
            MenuTrigger(h, menu, { variant: "ghost", class: "min-w-0 max-w-full" })
              .attr("aria-label", label)
              .children(
                identityAvatar(h, "trigger", label),
                h.span.class("max-w-40 truncate").children(label),
                MenuChevron(h),
              ),
            MenuPositioner(h, menu).children(
              MenuPopup(h, menu).children(
                current !== undefined &&
                  h.div
                    .class("flex items-center gap-2 px-2 py-2 font-medium")
                    .children(
                      identityAvatar(h, "current", label),
                      h.span.class("truncate").children(label),
                    ),
                items.flatMap(({ value, label }, index) => [
                  current !== undefined &&
                    index > 0 &&
                    (items[index - 1]?.value === "manage" || value === "create") &&
                    MenuSeparator(h, menu),
                  MenuItem(h, menu, { value }).children(
                    value === "manage" || value === "create"
                      ? actionIcon(h, value)
                      : identityAvatar(h, `item-${value}`, label),
                    h.span.class("truncate").children(label),
                  ),
                ]),
              ),
            ),
          ),
      }),
  })
  const fiber = BrowserHost.mount(OrganizationSelector, {}, root, {
    key: `organization-selector-${++instance}`,
    head: false,
    onEmit: onPick,
  }).pipe(Layer.launch, Effect.runFork)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}

function identityAvatar<Msg>(h: Html.H<Msg>, key: string, name: string) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase()
  return Avatar.Avatar(h, {
    key,
    props: {},
    view: (avatar) =>
      AvatarRoot(h, avatar, { size: "xs", shape: "rounded", variant: "brand" })
        .attr("aria-hidden", "true")
        .children(AvatarFallback(h, avatar)?.children(initials)),
  })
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
function actionIcon<Msg>(h: Html.H<Msg>, id: "create" | "manage") {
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
    case "create":
      return svg.children(
        h.circle.attrs({ cx: "12", cy: "12", r: "10" }),
        h.path.attrs({ d: "M8 12h8" }),
        h.path.attrs({ d: "M12 8v8" }),
      )
    case "manage":
      return svg.children(
        h.path.attrs({ d: "M18 21a8 8 0 0 0-16 0" }),
        h.circle.attrs({ cx: "10", cy: "8", r: "5" }),
        h.path.attrs({ d: "M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" }),
      )
  }
}
