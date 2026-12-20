import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import type { UserFilters } from "./ui/auth/admin-types.ts"
import { UserList } from "./ui/auth/admin-user-list.ts"

const pageSize = 25
const users = [
  "Alex Morgan",
  "Sam Lee",
  "Maya Chen",
  "Theo Blake",
  "Uma Das",
  "Ben Hall",
  "Vera Cruz",
  "Noah Park",
  "Wes Reed",
  "Cleo Moon",
  "Tara Bell",
  "Eli King",
  "Zoe Lane",
  "Omar West",
  "Yara Hill",
  "Finn Cole",
  "Will Shaw",
  "Ivy Ford",
  "Rae Grant",
  "Vic Stone",
  "Jules Moss",
  "Xena Fox",
  "Luis Dale",
  "Nia Ray",
  "Sofia Hart",
  "Hugo Reed",
  "Priya Jain",
  "Kai Lin",
  "Zane Wells",
  "Dan Kim",
  "Quinn Gray",
  "Tess Snow",
  "Gus Wood",
  "Rosa Cruz",
  "Lena Wu",
  "Max Diaz",
].map((displayName, index) => {
  const [first = "", last] = displayName.toLowerCase().split(" ")
  const subjectId = index < 2 ? first : `${last}.${first}`
  return {
    subjectId,
    displayName,
    email: `${subjectId}@example.test`,
    status: index % 5 === 4 ? "Inactive" : "Active",
    admin: index % 10 === 0,
    createdAt: Date.UTC(2025, 0, index + 1),
  }
})

const State = Schema.Struct({
  query: Schema.String,
  applied: Schema.String,
  selected: Schema.String,
  page: Schema.Int,
  filters: Schema.Struct({
    field: Schema.Literals(["all", "name", "email"]),
    match: Schema.Literals(["contains", "startsWith", "exact"]),
    status: Schema.Literals(["all", "active", "inactive"]),
    sort: Schema.Literals(["nameAsc", "nameDesc", "emailAsc", "emailDesc", "oldest", "newest"]),
  }),
})
const initial: typeof State.Type = {
  query: "",
  applied: "",
  selected: "",
  page: 1,
  filters: { field: "all", match: "contains", status: "all", sort: "nameAsc" },
}

function results({ applied, filters }: typeof State.Type) {
  const { field, match, status, sort } = filters
  const term = applied.trim().toLowerCase()
  function matches(value: string) {
    const text = value.toLowerCase()
    if (match === "exact") return text === term
    if (match === "startsWith") return text.startsWith(term)
    return text.includes(term)
  }
  return users
    .filter(
      (user) =>
        (status === "all" || user.status.toLowerCase() === status) &&
        (!term ||
          (field !== "email" && matches(user.displayName)) ||
          (field !== "name" && matches(user.email))),
    )
    .sort((a, b) => {
      switch (sort) {
        case "nameAsc":
          return a.displayName.localeCompare(b.displayName, "en")
        case "nameDesc":
          return b.displayName.localeCompare(a.displayName, "en")
        case "emailAsc":
          return a.email.localeCompare(b.email, "en")
        case "emailDesc":
          return b.email.localeCompare(a.email, "en")
        case "oldest":
          return a.createdAt - b.createdAt
        case "newest":
          return b.createdAt - a.createdAt
      }
    })
}

const Directory = Html.component({ name: "DirectoryPreview", model: State, message: State }).make({
  init: () => initial,
  update: (_, next) => next,
  view: (h, state) => {
    const { query, applied, page, filters } = state
    const matches = results(state)
    const start = (page - 1) * pageSize
    const rows = matches.slice(start, start + pageSize)
    const selected = rows.find((user) => user.subjectId === state.selected)
    const browse = (filters: UserFilters, page: number) => ({
      query,
      applied: query,
      filters,
      page,
      selected: "",
    })
    return h.div(
      UserList(h, {
        locale: "en-US",
        model: {
          busy: false,
          query,
          users: rows,
          selected,
          paging: { applied, page, filters, total: matches.length, dates: true },
        },
        actions: {
          query: (query) => ({ ...state, query }),
          browse,
          search: browse(filters, 1),
          reset: initial,
          select: (selected) => ({ ...state, selected }),
        },
      }),
      h.output(selected?.email ?? ""),
    )
  },
})

export function mount(root: HTMLElement): void {
  BrowserHost.mount(Directory, {}, root).pipe(Layer.launch, Effect.runFork)
}
