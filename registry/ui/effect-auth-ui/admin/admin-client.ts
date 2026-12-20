import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import type { AdminMessages } from "./admin.ts"

export const english = {
  title: "Administration",
  emailDomain: "Email domain",
  saved: "Change saved.",
  lastAdmin: "Keep at least one active administrator.",
  unknownState: "Unable to confirm the current state. Search again to refresh.",
  adminRequired: "Administrator access required.",
  signIn: "Sign in to continue.",
}
export interface AdminLocalization {
  readonly onNotice?: (message: string) => void
  readonly introduction?: string
  readonly locale?: string
  readonly messages?: Partial<AdminMessages & typeof english>
}

const User = Schema.Struct({
  subjectId: Schema.NonEmptyString,
  displayName: Schema.String,
  email: Schema.String,
  status: Schema.String,
  admin: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.optionalKey(Schema.Int),
})
const page = {
  sessions: Schema.Array(
    Schema.Struct({
      sessionId: Schema.NonEmptyString,
      issuedAt: Schema.Int,
      expiresAt: Schema.Int,
      absoluteExpiresAt: Schema.Int,
    }),
  ),
  nextCursor: Schema.optionalKey(Schema.String),
}
const Mutation = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["grant", "remove", "revokeAll"]),
    subjectId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("revoke"),
    subjectId: Schema.String,
    sessionId: Schema.String,
  }),
])
const Results = Schema.Struct({ users: Schema.Array(User) })
const Filters = Schema.Struct({
  field: Schema.Literals(["all", "name", "email"]),
  match: Schema.Literals(["contains", "startsWith", "exact"]),
  status: Schema.Literals(["all", "active", "inactive"]),
  sort: Schema.Literals(["nameAsc", "nameDesc", "emailAsc", "emailDesc", "oldest", "newest"]),
})
export const defaults: typeof Filters.Type = {
  field: "all",
  match: "contains",
  status: "all",
  sort: "nameAsc",
}
const Page = Schema.Struct({
  ...Results.fields,
  total: Schema.Int,
  dates: Schema.optionalKey(Schema.Boolean),
})
const Directory = Schema.Struct({
  ...Results.fields,
  query: Schema.String,
  paging: Schema.optionalKey(
    Schema.Struct({
      filters: Filters,
      applied: Schema.String,
      page: Schema.Int,
      total: Schema.Int,
      dates: Schema.Boolean,
    }),
  ),
})
const Detail = Schema.Struct({
  user: Schema.Struct({ ...User.fields, emailDomain: Schema.optionalKey(Schema.String) }),
  admin: Schema.Boolean,
})
const Tab = Schema.Literals(["overview", "sessions"])
const State = Schema.Struct({
  denied: Schema.optionalKey(Schema.Boolean),
  tab: Schema.optionalKey(Tab),
  ...Directory.fields,
  ...page,
  detail: Schema.optionalKey(Detail),
  notice: Schema.String,
})
export type State = typeof State.Type
export const empty: State = { query: "", notice: "", users: [], sessions: [] }
export const Model = Schema.Struct({
  data: State,
  busy: Schema.Boolean,
  confirm: Schema.optionalKey(Mutation),
})
export const Action = Schema.Union([
  Schema.Literal("search"),
  Schema.Struct({ page: Schema.Int, filters: Filters }),
  Schema.Literal("more"),
  Schema.Struct({ select: Schema.String }),
  Mutation,
])
export const Message = UiSchema.TaggedEnum({
  Query: { value: Schema.String },
  Search: {},
  Browse: { filters: Filters, page: Schema.Int },
  Reset: {},
  Select: { subjectId: Schema.String },
  More: {},
  Tab: { value: Tab },
  Request: { mutation: Mutation },
  Close: {},
  Cancel: {},
  Confirm: {},
  Done: { data: State },
})
export class Load extends Command.Service<Load>()("@effect-auth-ui/admin/Load", {
  args: { data: State, action: Action },
  success: Message,
}) {}

const post = <A>(name: string, body: unknown, schema: Schema.Decoder<A>) =>
  Effect.tryPromise({
    try: async (signal) => {
      const result = await fetch("/auth/admin/" + name, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        signal,
        headers: { "content-type": "application/json", "x-effect-auth-csrf": "1" },
        body: JSON.stringify(body),
      })
      if (!result.ok) throw result.status
      const value: unknown = await result.json()
      return value
    },
    catch: (error) => (typeof error === "number" ? error : 0),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))

export const directoryState = ({ users, query, paging }: State): typeof Directory.Type =>
  paging ? { users, query, paging } : { users, query }

export function createAdminRequests({ messages, onNotice }: AdminLocalization = {}) {
  const text = { ...english, ...messages }
  return Load.toLayer(
    Effect.succeed(({ data, action }) =>
      Effect.gen(function* () {
        if (action === "search") {
          const { users } = yield* post("search", { query: data.query }, Results)
          return { ...empty, query: data.query, users }
        }
        if (typeof action === "object" && "page" in action) {
          const { filters, page } = action
          const query = data.query
          const result = yield* post("page", { ...filters, query, page }, Page).pipe(
            Effect.catchIf(
              (error) => error === 404 && !data.paging,
              () => Effect.succeed(null),
            ),
          )
          if (!result) {
            const { users } = yield* post("search", { query }, Results)
            return { ...empty, query, users }
          }
          const { users, total } = result
          const dates =
            result.dates || data.paging?.dates || users.some((user) => user.createdAt !== undefined)
          return { ...empty, query, users, paging: { page, total, filters, applied: query, dates } }
        }
        if (action === "more") {
          if (!data.detail || !data.nextCursor) return data
          const next = yield* post(
            "sessions",
            { subjectId: data.detail.user.subjectId, cursor: data.nextCursor },
            Schema.Struct(page),
          )
          const { nextCursor: _, ...current } = data
          return { ...current, ...next, sessions: [...data.sessions, ...next.sessions] }
        }
        const subjectId = "select" in action ? action.select : action.subjectId
        let notice = ""
        if ("kind" in action) {
          const { kind, ...target } = action
          yield* post(kind, target, Schema.Struct({ ok: Schema.Literal(true) }))
          notice = text.saved
        }
        const detail = yield* post("detail", { subjectId }, Detail)
        const sessions = yield* post("sessions", { subjectId }, Schema.Struct(page))
        if (notice && onNotice) {
          onNotice(notice)
          notice = ""
        }
        return {
          ...directoryState(data),
          users: data.users.map((user) =>
            user.subjectId === subjectId && user.admin !== undefined
              ? { ...user, admin: detail.admin }
              : user,
          ),
          detail,
          ...sessions,
          notice,
          tab: "select" in action ? ("overview" as const) : (data.tab ?? "overview"),
        }
      }).pipe(
        Effect.catch((error) => {
          if (error === 409) return Effect.succeed({ ...data, notice: text.lastAdmin })
          let notice = text.unknownState
          if (error === 403) notice = text.adminRequired
          if (error === 401) notice = text.signIn
          return Effect.succeed({
            ...empty,
            notice,
            denied: error === 401 || error === 403,
            query: data.query,
          })
        }),
        Effect.map((data) => Message.Done({ data })),
      ),
    ),
  )
}
