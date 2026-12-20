import type * as Html from "effect/ui/html/Html"

import * as Dialog from "effect/ui/kit/Dialog"
import { DialogBackdrop, DialogViewport, DialogPopup, DialogTitle, DialogBody } from "#ui/dialog"
import { Button } from "#ui/button"
import type * as View from "effect/ui/View"

export interface OrganizationDisclosure<Msg> {
  readonly cancel: string
  readonly expanded: boolean
  readonly trigger: ReturnType<typeof Html.ref<"button">>
  readonly firstField: ReturnType<typeof Html.ref<"input">>
  readonly toggle: Msg
  readonly notice?: string
}

export const organizationModal = true

export function organizationForm<Msg>(
  h: Html.H<Msg>,
  disclosure: OrganizationDisclosure<Msg>,
  title: string,
  busy: boolean,
  form: View.Content<Msg> | { withCancel: (cancel: View.Content<Msg>) => View.Content<Msg> },
) {
  const props = { type: "button", disabled: busy } as const
  return Dialog.Dialog(h, {
    props: { open: disclosure.expanded, modal: true },
    onEmit: {
      RequestedOpen: () => (!busy && !disclosure.expanded ? disclosure.toggle : undefined),
      RequestedClose: () => (!busy && disclosure.expanded ? disclosure.toggle : undefined),
      Settled: () => undefined,
    },
    view: (dialog) => {
      const cancel = dialog
        .close(Button(h, { props, variant: "outline" }))
        .children(disclosure.cancel)
      return h.div
        .class("org-disclosure")
        .children(
          dialog.trigger(Button(h, { props })).children(title),
          dialog
            .portal(h.div)
            ?.children(
              DialogBackdrop(h, dialog),
              DialogViewport(h, dialog).children(
                DialogPopup(h, dialog).children(
                  DialogTitle(h, dialog).children(title),
                  disclosure.expanded &&
                    disclosure.notice &&
                    h.p.attr("role", "status").children(disclosure.notice),
                  DialogBody(h, { scrollable: true }).children(
                    "withCancel" in form ? form.withCancel(cancel) : form,
                  ),
                  !("withCancel" in form) && cancel,
                ),
              ),
            ),
        )
    },
  })
}
