import * as Schema from "effect/Schema"
import * as Html from "effect/ui/html/Html"
import { Admin } from "./admin.ts"
import {
  type Action,
  type AdminLocalization,
  defaults,
  directoryState,
  empty,
  english,
  Load,
  Model,
  Message,
} from "./admin-client.ts"

export function createAdminPanel(localization: AdminLocalization = {}) {
  const text = { ...english, ...localization.messages }
  return Html.component({
    name: "Administration",
    props: Schema.Struct({}),
    model: Model,
    message: Message,
  }).make({
    init: ($) =>
      $.set({ data: empty, busy: true }).run(
        Load.make({ data: empty, action: { page: 1, filters: defaults } }),
      ),
    update: ($, message) => {
      const { data, busy, confirm } = $.model
      if (message._tag === "Done") return { data: message.data, busy: false }
      if (busy) return $.model
      const load = (action: typeof Action.Type, next = data) =>
        $.set({ data: next, busy: true }).run(Load.make({ data: next, action }))
      if (confirm) {
        if (message._tag === "Cancel") return { data, busy: false }
        if (message._tag === "Confirm" && confirm.subjectId === data.detail?.user.subjectId)
          return load(confirm)
        return $.model
      }
      switch (message._tag) {
        case "Close":
          return { data: { ...empty, ...directoryState(data) }, busy: false }
        case "Tab":
          return { data: { ...data, tab: message.value }, busy: false }
        case "Query":
          return { data: { ...data, query: message.value }, busy: false }
        case "Search":
          return load({ page: 1, filters: data.paging?.filters ?? defaults })
        case "Browse":
          return load({ page: message.page, filters: message.filters })
        case "Reset":
          return load({ page: 1, filters: defaults }, { ...data, query: "" })
        case "Select":
          return load({ select: message.subjectId })
        case "More":
          return load("more")
        case "Request":
          return { data, busy: false, confirm: message.mutation }
        default:
          return $.model
      }
    },
    view: (h, { data, busy, confirm }) =>
      h.main.class("admin-page").children(
        h.h1(text.title),
        ...(localization.introduction ? [h.p(localization.introduction)] : []),
        Admin(h, {
          ...localization,
          model: {
            ...data,
            busy,
            confirm,
            selected: data.detail?.user,
            isAdmin: data.detail?.admin ?? false,
            additionalFields:
              data.detail?.user.emailDomain !== undefined
                ? [{ label: text.emailDomain, value: data.detail.user.emailDomain }]
                : [],
          },
          actions: {
            query: (value) => Message.Query({ value }),
            search: Message.Search(),
            browse: (filters, page) => Message.Browse({ filters, page }),
            reset: Message.Reset(),
            select: (subjectId) => Message.Select({ subjectId }),
            more: Message.More(),
            tab: (value) => Message.Tab({ value }),
            request: (mutation) => Message.Request({ mutation }),
            close: Message.Close(),
            cancel: Message.Cancel(),
            confirm: Message.Confirm(),
          },
        }),
      ),
  })
}

export const AdminPanel = createAdminPanel()
