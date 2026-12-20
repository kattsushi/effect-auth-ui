import type * as Html from "effect/ui/html/Html"
import { organizationTable as adminTable } from "./admin-table.ts"
import { adminButtons } from "./admin-buttons.ts"
import {
  directoryControls,
  directoryCopy,
  type AdminButtons,
  type AdminUser,
  type UserFilters,
  type UserPaging,
} from "./admin-types.ts"
import { adminInput } from "./admin-input.ts"

export type UserListMessages = typeof directoryCopy

export interface UserListProps<Msg> {
  readonly locale?: string
  readonly messages?: Partial<UserListMessages>
  readonly model: {
    readonly busy: boolean
    readonly confirm?: unknown
    readonly selected?: AdminUser | undefined
    readonly paging?: UserPaging
    readonly query: string
    readonly users: ReadonlyArray<AdminUser>
  }
  readonly actions: {
    readonly query: (value: string) => Msg
    readonly browse?: (filters: UserFilters, page: number) => Msg
    readonly reset?: Msg
    readonly search: Msg
    readonly select: (subjectId: string) => Msg
  }
  readonly controls?: AdminButtons<Msg> & { readonly input: Html.H<Msg>["input"] }
}

export function UserList<Msg>(
  h: Html.H<Msg>,
  { model, actions, controls, messages, locale }: UserListProps<Msg>,
) {
  const text = { ...directoryCopy, ...messages }
  const { primary, secondary } = controls ?? adminButtons(h)
  const disabled = model.busy || !!model.confirm
  const controlsPage = directoryControls(
    h,
    text,
    (locked) => (controls ? secondary.disabled(locked) : adminButtons(h, locked).secondary),
    disabled,
    model,
    actions,
  )
  const role = (user: AdminUser) => (user.admin ? text.admin : "—")
  const created = (user: AdminUser) =>
    user.createdAt === undefined
      ? "—"
      : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
          user.createdAt,
        )
  return h.section.class("admin-users").children(
    h.h2(text.users),
    !controlsPage && h.p(text.searchHint),
    h.form
      .class("admin-search")
      .attr("aria-label", text.userSearch)
      .on("submit", actions.search)
      .children(
        h.label(
          text.searchUsers,
          (controls?.input ?? adminInput(h))
            .attr("type", "search")
            .value(model.query)
            .disabled(disabled)
            .on("input", ({ value }) => actions.query(value)),
        ),
        primary.attr("type", "submit").disabled(disabled).children(text.search),
        controlsPage?.fields,
      ),
    model.users.length === 0
      ? !model.busy &&
          h.p(
            model.query || (model.paging && model.paging.filters.status !== "all")
              ? text.noMatches
              : text.noUsers,
          )
      : adminTable(h, {
          label: text.users,
          density: "compact",
          rows: model.users,
          rowKey: ({ subjectId }) => subjectId,
          empty: text.noUsers,
          columns: [
            {
              key: "user",
              heading: text.users,
              rowHeader: true,
              cell: (user) =>
                secondary
                  .attrs({
                    type: "button",
                    "aria-label": `${user.displayName} ${user.email} ${user.status}`,
                    "aria-current": user.subjectId === model.selected?.subjectId ? "true" : "false",
                  })
                  .disabled(disabled)
                  .on("click", actions.select(user.subjectId))
                  .children(h.strong(user.displayName), h.span(user.email)),
            },
            {
              key: "status",
              heading: text.status,
              cell: (user) => user.status,
            },
            ...(model.users.some((user) => user.admin !== undefined)
              ? [{ key: "roles", heading: text.roles, cell: role }]
              : []),
            ...(model.paging?.dates || model.users.some((user) => user.createdAt !== undefined)
              ? [{ key: "created", heading: text.created, cell: created }]
              : []),
          ],
        }),
    controlsPage?.navigation,
  )
}
