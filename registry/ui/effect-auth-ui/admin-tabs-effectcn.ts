import type * as Html from "effect/ui/html/Html"
import type { AdminTabsProps } from "./admin-types.ts"
import * as Effect from "effect/Effect"
import * as Mount from "effect/ui/Mount"
import * as Dialog from "effect/ui/kit/Dialog"
import {
  DialogBackdrop,
  DialogViewport,
  DialogPopup,
  DialogTitle,
  DialogBody,
  DialogFooter,
} from "#ui/dialog"
import { Button } from "#ui/button"
import * as Tabs from "effect/ui/kit/Tabs"
import { TabsIndicator, TabsList, TabsPanel, TabsRoot, TabsTab } from "#ui/tabs"

// The row is disabled during the detail request, before Dialog can capture focus.
const restoreRow = Mount.make("Admin.RestoreRow", {}, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() =>
      node
        .closest(".admin-layout")
        ?.querySelector<HTMLButtonElement>('.admin-users button[aria-current="true"]'),
    ),
    (row) =>
      Effect.sync(() => {
        if (row) requestAnimationFrame(() => row.focus())
      }),
  ).pipe(Effect.andThen(Effect.never)),
)

export function adminTabs<Msg>(h: Html.H<Msg>, options: AdminTabsProps<Msg>) {
  const { close, locked, label, status } = options
  if (close === undefined) return detailTabs(h, options)
  const closeButton = Button(h, { variant: "outline", props: { type: "button", disabled: locked } })
  return Dialog.Dialog(h, {
    props: { open: true, modal: true },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => (locked ? undefined : close),
      Settled: () => undefined,
    },
    view: (dialog) =>
      h.div
        .onMount(restoreRow())
        .children(
          dialog
            .portal(h.div)
            ?.children(
              DialogBackdrop(h, dialog),
              DialogViewport(h, dialog).children(
                DialogPopup(h, dialog, { class: "admin-dialog min-w-0", size: "lg" }).children(
                  DialogTitle(h, dialog).children(label),
                  status && h.p.attr("role", "status").children(status),
                  DialogBody(h, { scrollable: true, class: "admin-details" }).children(
                    detailTabs(h, options),
                  ),
                  DialogFooter(h).children(dialog.close(closeButton).children(options.closeLabel)),
                ),
              ),
            ),
        ),
  })
}
adminTabs.modal = true

function detailTabs<Msg>(h: Html.H<Msg>, options: AdminTabsProps<Msg>) {
  return Tabs.Tabs(h, {
    props: { value: options.value, tabs: options.items },
    onEmit: {
      Selected: ({ value }) => {
        const item = options.items.find((item) => item.value === value)
        return item && options.onChange(item.value)
      },
    },
    view: (tabs) =>
      TabsRoot(h, tabs).children(
        TabsList(h, tabs, { variant: "segmented", class: "max-w-full flex-wrap" })
          .attr("aria-label", options.label)
          .children(
            options.items.map(({ value, label }) => TabsTab(h, tabs, { value }).children(label)),
            TabsIndicator(h, tabs),
          ),
        options.items.map(({ value }) =>
          TabsPanel(h, tabs, { value })?.children(options.panel(value)),
        ),
      ),
  })
}
