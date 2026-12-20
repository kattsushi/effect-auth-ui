import * as Mount from "effect/ui/Mount"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import * as UiSchema from "effect/ui/UiSchema"
import * as Menu from "effect/ui/kit/Menu"
import * as Avatar from "effect/ui/kit/Avatar"
import { AvatarRoot, AvatarFallback } from "#ui/avatar"
import { UserAvatar } from "./user-avatar.ts"
import {
  MenuItem,
  MenuPopup,
  MenuPositioner,
  MenuTrigger,
  MenuChevron,
  MenuSeparator,
} from "#ui/menu"

const Message = UiSchema.TaggedEnum({
  Open: {},
  Close: {},
  Pick: { id: Schema.String },
})
let instance = 0

export function mountUserButton(
  root: HTMLElement,
  options: {
    label: string
    guestLabel?: string
    mountTheme?: (root: HTMLElement) => () => void
    variant?: "icon" | "full"
    user?: { name: string; email: string; image?: string }
    signOut: string
    items: ReadonlyArray<{ id: string; label: string }>
    onPick: (id: string) => void
  },
): () => void {
  const { label, user, onPick } = options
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
  const identity = <Msg>(h: Html.H<Msg>, key: string, details: boolean) => [
    user
      ? UserAvatar(h, user, key)
      : Avatar.Avatar(h, {
          key,
          props: {},
          view: (avatar) =>
            AvatarRoot(h, avatar).children(
              AvatarFallback(h, avatar)?.children(actionIcon(h, "guest")),
            ),
        }),
    details &&
      h.span
        .class("grid min-w-0 gap-0.5 text-left text-sm leading-5")
        .children(
          h.span
            .class("truncate font-medium")
            .children(user?.name || user?.email || options.guestLabel || label),
          user &&
            h.span.class("truncate text-xs leading-4 text-muted-foreground").children(user.email),
        ),
  ]
  const items = options.items.map(({ id, label }) => ({ value: id, label }))
  if (user) items.push({ value: "sign-out", label: options.signOut })
  const UserButton = Html.component({
    name: "UserButton",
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
            MenuTrigger(h, menu, {
              variant: "ghost",
              class: full ? "h-auto max-w-full gap-2 p-2" : "size-10 rounded-full p-0",
            })
              .attr("aria-label", label)
              .children(
                identity(h, "trigger", full),
                full && MenuChevron(h, { class: "ml-auto shrink-0" }),
              ),
            MenuPositioner(h, menu).children(
              MenuPopup(h, menu).children(
                h.div
                  .class("flex items-center gap-2 px-2 py-2")
                  .children(identity(h, "identity", true)),
                MenuSeparator(h, menu),
                items.flatMap(({ value, label }, index) => [
                  theme && model.open && index === options.items.length && h.div.onMount(theme()),
                  index > 0 &&
                    (value === "sign-out" || value === "light") &&
                    MenuSeparator(h, menu),
                  MenuItem(h, menu, {
                    value,
                    variant: value === "sign-out" ? "destructive" : "default",
                  }).children(actionIcon(h, value), h.span.class("truncate").children(label)),
                ]),
                theme && model.open && !user && h.div.onMount(theme()),
              ),
            ),
          ),
      }),
  })
  const fiber = BrowserHost.mount(UserButton, {}, root, {
    key: `user-button-${++instance}`,
    head: false,
    onEmit: onPick,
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
function actionIcon<Msg>(h: Html.H<Msg>, id: string) {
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
    case "register":
      return svg.children(
        h.path.attrs({ d: "M2 21a8 8 0 0 1 13.292-6" }),
        h.circle.attrs({ cx: "10", cy: "8", r: "5" }),
        h.path.attrs({ d: "M19 16v6" }),
        h.path.attrs({ d: "M22 19h-6" }),
      )
    case "login":
      return svg.children(
        h.path.attrs({ d: "M10 12h.01" }),
        h.path.attrs({ d: "M18 20V6a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v14" }),
        h.path.attrs({ d: "M2 20h20" }),
      )
    case "settings":
      return svg.children(
        h.path.attrs({ d: "M14 17H5" }),
        h.path.attrs({ d: "M19 7h-9" }),
        h.circle.attrs({ cx: "17", cy: "17", r: "3" }),
        h.circle.attrs({ cx: "7", cy: "7", r: "3" }),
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
    case "admin":
      return svg.children(
        h.path.attrs({
          d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
        }),
        h.path.attrs({ d: "m9 12 2 2 4-4" }),
      )
    case "sign-out":
      return svg.children(
        h.path.attrs({ d: "M11 20H2" }),
        h.path.attrs({
          d: "M11 4.562v16.157a1 1 0 0 0 1.242.97L19 20V5.562a2 2 0 0 0-1.515-1.94l-4-1A2 2 0 0 0 11 4.561z",
        }),
        h.path.attrs({ d: "M11 4H8a2 2 0 0 0-2 2v14" }),
        h.path.attrs({ d: "M14 12h.01" }),
        h.path.attrs({ d: "M22 20h-3" }),
      )
    default:
      return svg.children(
        h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
        h.path.attrs({ d: "M20 21a8 8 0 0 0-16 0" }),
      )
  }
}
