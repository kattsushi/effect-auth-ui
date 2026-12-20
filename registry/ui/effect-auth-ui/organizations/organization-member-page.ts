import * as Schema from "effect/Schema"
import type * as Html from "effect/ui/html/Html"
import { organizationButtons } from "./organization-buttons.ts"
import { organizationFilter } from "./organization-filter.ts"
import { organizationInput } from "./organization-input.ts"
import type { OrganizationMember } from "./organization-members.ts"

export type { OrganizationFilterProps } from "./organization-filter-props.ts"

export const MemberFilters = Schema.Struct({
  search: Schema.String,
  role: Schema.String,
  sort: Schema.String,
  size: Schema.optionalKey(Schema.Literals([10, 20, 50])),
  page: Schema.optionalKey(Schema.Int),
  showEmail: Schema.optionalKey(Schema.Boolean),
  showRoles: Schema.optionalKey(Schema.Boolean),
})
export const memberDefaults: typeof MemberFilters.Type = { search: "", role: "", sort: "" }
export const memberCopy = {
  searchMembers: "Search name, email or ID",
  filterRole: "Filter by role",
  allRoles: "All roles",
  sort: "Sort by",
  defaultOrder: "Default order",
  memberAsc: "Member ID A–Z",
  memberDesc: "Member ID Z–A",
  emailAsc: "Email A–Z",
  emailDesc: "Email Z–A",
  nameAsc: "Name A–Z",
  nameDesc: "Name Z–A",
  roleAsc: "Roles A–Z",
  roleDesc: "Roles Z–A",
  noMembers: "No matching members.",
  perPage: "Members per page",
  previous: "Previous",
  next: "Next",
  range: (start: number, end: number, total: number) => `${start}–${end} of ${total}`,
  columns: "Columns",
  emailColumn: "Email",
  rolesColumn: "Roles",
  resetMembers: "Clear filters",
}

export function memberPage(
  rows: ReadonlyArray<OrganizationMember>,
  { search, role, sort, size = 10, page = 1 }: typeof MemberFilters.Type,
  locale: string,
) {
  const query = search.trim().toLowerCase()
  const matches = rows.filter(
    (row) =>
      (!role || row.roles.includes(role)) &&
      [row.subjectId, row.name, row.email].some((field) => field?.toLowerCase().includes(query)),
  )
  if (sort) {
    const value = (row: OrganizationMember) => {
      if (sort.startsWith("role")) return row.roles.join(", ")
      if (sort.startsWith("name")) return row.name ?? row.subjectId
      if (sort.startsWith("email")) return row.email ?? row.subjectId
      return row.subjectId
    }
    const direction = sort.endsWith("Desc") ? -1 : 1
    matches.sort(
      (a, b) =>
        direction * value(a).localeCompare(value(b), locale) ||
        a.subjectId.localeCompare(b.subjectId, locale),
    )
  }
  const total = matches.length
  const current = Math.max(1, Math.min(page, Math.ceil(total / size)))
  const start = (current - 1) * size
  return { visible: matches.slice(start, start + size), total, page: current, start, size }
}

const pageSize = (value: string) => {
  if (value === "50") return 50
  return value === "20" ? 20 : 10
}
export function browseMembers<Msg>(
  h: Html.H<Msg>,
  management: {
    readonly members: ReadonlyArray<OrganizationMember>
    readonly availableRoles: ReadonlyArray<string>
  },
  filters: typeof MemberFilters.Type = memberDefaults,
  locale: string,
  copy: typeof memberCopy,
  disabled: boolean,
  openFilter: string | undefined,
  setOpen: (id: string, open: boolean) => Msg,
  update: (filters: typeof MemberFilters.Type) => Msg,
) {
  const { members, availableRoles } = management
  const { visible, total, page, start, size } = memberPage(members, filters, locale)
  const roles = [...new Set([...availableRoles, ...members.flatMap((row) => row.roles)])]
  if (filters.role && !roles.includes(filters.role)) roles.push(filters.role)
  const hasEmail = members.some((row) => row.email)
  const option = (value: string, label: string) => ({ value, label })
  const select = (
    key: "sort" | "role" | "size",
    label: string,
    items: ReadonlyArray<ReturnType<typeof option>>,
  ) => {
    const id = `memberFilters-${key}`
    return organizationFilter(h, {
      id,
      label,
      items,
      disabled,
      value: key === "size" ? String(size) : filters[key],
      open: openFilter === id && !disabled,
      setOpen: (open) => setOpen(id, open),
      pick: (value) =>
        key === "size"
          ? update({ ...filters, size: pageSize(value), page: 1 })
          : update({ ...filters, [key]: value, page: 1 }),
    })
  }
  const column = (key: "showEmail" | "showRoles", label: string) =>
    h.label.children(
      h.input
        .attr("type", "checkbox")
        .checked(filters[key] !== false)
        .disabled(disabled)
        .on("change", ({ checked }) => update({ ...filters, [key]: checked })),
      label,
    )
  const button = (locked: boolean) =>
    organizationButtons(h, locked).secondary.attr("type", "button")
  const toolbar = members.length
    ? h.div.children(
        h.div.class("org-filters").children(
          organizationInput(h)
            .attrs({
              type: "search",
              placeholder: copy.searchMembers,
              "aria-label": copy.searchMembers,
            })
            .disabled(disabled)
            .value(filters.search)
            .on("input", ({ value }) => update({ ...filters, search: value, page: 1 })),
          roles.length > 0 &&
            select("role", copy.filterRole, [
              option("", copy.allRoles),
              ...roles.map((id) => option(id, id)),
            ]),
          select("sort", copy.sort, [
            option("", copy.defaultOrder),
            option("idAsc", copy.memberAsc),
            option("idDesc", copy.memberDesc),
            ...(members.some((row) => row.name)
              ? [option("nameAsc", copy.nameAsc), option("nameDesc", copy.nameDesc)]
              : []),
            ...(hasEmail
              ? [option("emailAsc", copy.emailAsc), option("emailDesc", copy.emailDesc)]
              : []),
            option("roleAsc", copy.roleAsc),
            option("roleDesc", copy.roleDesc),
          ]),
          (!!filters.search || !!filters.role) &&
            button(disabled)
              .on("click", update({ ...filters, search: "", role: "", page: 1 }))
              .children(copy.resetMembers),
        ),
        h.div
          .class("org-actions org-columns")
          .attrs({ role: "group", "aria-label": copy.columns })
          .children(
            h.span(copy.columns),
            hasEmail && column("showEmail", copy.emailColumn),
            column("showRoles", copy.rolesColumn),
          ),
      )
    : undefined
  const footer = members.length
    ? h.footer.class("org-actions org-paging").children(
        total > 0 &&
          h.span
            .attr("aria-live", "polite")
            .children(copy.range(start + 1, start + visible.length, total)),
        h.div.class("org-actions org-page-size").children(
          h.span(copy.perPage),
          select(
            "size",
            copy.perPage,
            ["10", "20", "50"].map((n) => option(n, n)),
          ),
        ),
        h.div.class("org-actions org-page-nav").children(
          button(disabled || page === 1)
            .on("click", update({ ...filters, page: page - 1 }))
            .children(copy.previous),
          button(disabled || start + size >= total)
            .on("click", update({ ...filters, page: page + 1 }))
            .children(copy.next),
        ),
      )
    : undefined
  return {
    toolbar,
    footer,
    noMatches: members.length > 0 && !total,
    model: {
      members: visible,
      showEmail: hasEmail && filters.showEmail !== false,
      showRoles: filters.showRoles !== false,
    },
  }
}
