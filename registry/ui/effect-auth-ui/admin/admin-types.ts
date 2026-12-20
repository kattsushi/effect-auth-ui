import type * as View from "effect/ui/View"
import type * as Html from "effect/ui/html/Html"

export type AdminTab = "overview" | "sessions"
export interface AdminTabsProps<Msg> {
  readonly close?: Msg | undefined
  readonly closeLabel: string
  readonly locked: boolean
  readonly status: string
  readonly label: string
  readonly value: AdminTab
  readonly items: ReadonlyArray<{ value: AdminTab; label: string; disabled: boolean }>
  readonly onChange: (value: AdminTab) => Msg
  readonly panel: (value: AdminTab) => View.Content<Msg, never>
}

export interface AdminUser {
  readonly subjectId: string
  readonly displayName: string
  readonly email: string
  readonly admin?: boolean
  readonly createdAt?: number
  readonly status: string
}

export interface AdminButtons<Msg> {
  readonly primary: ReturnType<Html.H<Msg>["button"]["class"]>
  readonly secondary: ReturnType<Html.H<Msg>["button"]["class"]>
}

export interface UserFilters {
  readonly field: "all" | "name" | "email"
  readonly match: "contains" | "startsWith" | "exact"
  readonly status: "all" | "active" | "inactive"
  readonly sort: "nameAsc" | "nameDesc" | "emailAsc" | "emailDesc" | "oldest" | "newest"
}

export interface UserPaging {
  readonly page: number
  readonly applied: string
  readonly filters: UserFilters
  readonly total: number
  readonly dates: boolean
}

export const directoryCopy = {
  users: "Users",
  searchHint: "Search by name or email. Up to 25 matches are shown.",
  userSearch: "User search",
  searchUsers: "Search users",
  search: "Search",
  noMatches: "No matches. Clear the search and try again.",
  noUsers: "No users found.",
  field: "Search in",
  allFields: "Name or email",
  name: "Name",
  email: "Email",
  match: "Match",
  contains: "Contains",
  startsWith: "Starts with",
  exact: "Exact",
  status: "Status",
  allStatuses: "All statuses",
  active: "Active",
  inactive: "Not active",
  sort: "Sort by",
  nameAsc: "Name A–Z",
  nameDesc: "Name Z–A",
  emailAsc: "Email A–Z",
  emailDesc: "Email Z–A",
  oldest: "Oldest first",
  newest: "Newest first",
  reset: "Reset",
  previous: "Previous",
  next: "Next",
  range: (start: number, end: number, total: number) => `${start}–${end} of ${total}`,
  roles: "Roles",
  admin: "Administrator",
  created: "Created",
}

export function directoryControls<Msg>(
  h: Html.H<Msg>,
  text: typeof directoryCopy,
  button: (locked: boolean) => AdminButtons<Msg>["secondary"],
  disabled: boolean,
  model: {
    readonly paging?: UserPaging
    readonly query: string
    readonly users: readonly AdminUser[]
  },
  actions: { readonly browse?: (filters: UserFilters, page: number) => Msg; readonly reset?: Msg },
) {
  const { paging } = model
  const { browse, reset } = actions
  if (!paging || !browse) return
  const { page, total, filters, applied, dates } = paging
  const option = ([value, label]: readonly [string, string]) =>
    h.option.attr("value", value).children(label)
  const pick = <K extends keyof UserFilters>(
    key: K,
    items: ReadonlyArray<readonly [UserFilters[K], string]>,
  ) =>
    h.label(
      text[key],
      h.select
        .value(filters[key])
        .disabled(disabled)
        .on("change", ({ value }) => browse({ ...filters, [key]: value }, 1))
        .children(...items.map(option)),
    )
  const start = (page - 1) * 25
  const end = start + model.users.length
  const locked = disabled || applied !== model.query
  return {
    fields: h.div.class("admin-filters").children(
      pick("field", [
        ["all", text.allFields],
        ["name", text.name],
        ["email", text.email],
      ]),
      pick("match", [
        ["contains", text.contains],
        ["startsWith", text.startsWith],
        ["exact", text.exact],
      ]),
      pick("status", [
        ["all", text.allStatuses],
        ["active", text.active],
        ["inactive", text.inactive],
      ]),
      pick("sort", [
        ["nameAsc", text.nameAsc],
        ["nameDesc", text.nameDesc],
        ["emailAsc", text.emailAsc],
        ["emailDesc", text.emailDesc],
        ...(dates
          ? ([
              ["newest", text.newest],
              ["oldest", text.oldest],
            ] as const)
          : []),
      ]),
      reset !== undefined &&
        button(disabled).attr("type", "button").on("click", reset).children(text.reset),
    ),
    navigation: h.footer.class("admin-paging").children(
      h.span
        .attr("aria-live", "polite")
        .children(model.users.length ? text.range(start + 1, end, total) : text.range(0, 0, total)),
      button(locked || page === 1)
        .attr("type", "button")
        .on("click", browse(filters, Math.max(1, page - 1)))
        .children(text.previous),
      button(locked || end >= total)
        .attr("type", "button")
        .on("click", browse(filters, page + 1))
        .children(text.next),
    ),
  }
}
