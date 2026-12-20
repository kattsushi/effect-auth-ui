import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { SubjectId } from "@effect-auth-ui/core/Identity"
import { authorize, pageSize, type Identity } from "./internal.js"

/** Select the fields this operation may disclose. */
export const makeUserSchema = <const F extends Schema.Struct.Fields>(
  fields: F & { readonly subjectId?: never },
) => Schema.Struct({ ...fields, subjectId: SubjectId })

export const User = makeUserSchema({
  displayName: Schema.String,
  email: Schema.String,
  status: Schema.String,
})
export type User = typeof User.Type

export class DirectoryUnavailable extends Schema.TaggedError<
  DirectoryUnavailable,
  { readonly brand: unique symbol }
>()("DirectoryUnavailable", {}) {}

export const PageQuery = Schema.Struct({
  query: Schema.String,
  page: Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(2147483647)),
  field: Schema.Literals(["all", "name", "email"]),
  match: Schema.Literals(["contains", "startsWith", "exact"]),
  status: Schema.Literals(["all", "active", "inactive"]),
  sort: Schema.Literals(["nameAsc", "nameDesc", "emailAsc", "emailDesc", "oldest", "newest"]),
})
export type PageQuery = typeof PageQuery.Type

export interface Source<Detail extends Identity = User, Summary extends Identity = Detail> {
  readonly search: (
    query: string,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<Summary>, DirectoryUnavailable>
  /** Count and slice the same filtered, stably ordered snapshot. */
  readonly page?: (
    input: PageQuery,
    limit: number,
  ) => Effect.Effect<
    { readonly users: ReadonlyArray<Summary>; readonly total: number; readonly dates?: boolean },
    DirectoryUnavailable
  >
  readonly find: (id: SubjectId) => Effect.Effect<Detail | null, DirectoryUnavailable>
}

export type Projection<A extends Identity> = Schema.Schema<A> & {
  readonly fields: { readonly subjectId: typeof SubjectId }
}
export type Options<E, R, D extends Identity, S extends Identity> = {
  readonly requireSession: Effect.Effect<Identity, E, R>
  readonly source: Source<NoInfer<D>, NoInfer<S>>
  readonly userSchema: Projection<D>
}

const project = <A extends Identity>(schema: Projection<A>) => {
  const decode = Schema.decodeUnknownEffect(Schema.toType(schema))
  return (row: A) => decode(row).pipe(Effect.mapError(() => new DirectoryUnavailable()))
}

/** Bind a request's live requireSession Effect, not a cached identity or an actor from the payload. */
export function make<E, R>(
  requireSession: Effect.Effect<Identity, E, R>,
  source: Source,
): ReturnType<typeof build<E, R, User, User>>
export function make<E, R, D extends Identity>(
  options: Options<E, R, D, D> & { readonly searchSchema?: never },
): ReturnType<typeof build<E, R, D, D>>
export function make<E, R, D extends Identity, S extends Identity>(
  options: Options<E, R, D, S> & { readonly searchSchema: Projection<S> },
): ReturnType<typeof build<E, R, D, S>>
export function make<E, R, D extends Identity, S extends Identity>(
  ...args:
    | [Effect.Effect<Identity, E, R>, Source]
    | [Options<E, R, D, S> & { readonly searchSchema?: Projection<S> }]
) {
  if (args.length === 2) return build(args[0], args[1], User, User)
  const { requireSession, source, userSchema, searchSchema } = args[0]
  return build<E, R, D, S | D>(requireSession, source, userSchema, searchSchema ?? userSchema)
}

const build = <E, R, D extends Identity, S extends Identity>(
  requireSession: Effect.Effect<Identity, E, R>,
  source: Source<D, S>,
  detail: Projection<D>,
  summary: Projection<S>,
) => {
  const projectUser = project(detail)
  const projectSummary = project(summary)
  const page = source.page
  const pageUsers = (input: PageQuery) =>
    Effect.gen(function* () {
      yield* authorize(requireSession, "users.read")
      if (!page || !Schema.is(PageQuery)(input)) return yield* new DirectoryUnavailable()
      const { users, total, dates } = yield* page(input, pageSize)
      const remaining = total - (input.page - 1) * pageSize
      if (
        !Number.isSafeInteger(total) ||
        total < 0 ||
        users.length !== Math.max(0, Math.min(pageSize, remaining))
      )
        return yield* new DirectoryUnavailable()
      return {
        users: yield* Effect.forEach(users, projectSummary),
        total,
        ...(dates === true ? { dates: true } : {}),
      }
    })
  return {
    ...(page ? { pageUsers } : {}),
    searchUsers: (query: string) =>
      Effect.gen(function* () {
        yield* authorize(requireSession, "users.read")
        const users = yield* source.search(query, pageSize)
        return yield* Effect.forEach(Array.take(users, pageSize), projectSummary)
      }),
    getUser: (subjectId: SubjectId) =>
      Effect.gen(function* () {
        yield* authorize(requireSession, "users.read")
        const user = yield* source.find(subjectId)
        if (user === null) return null
        const detail = yield* projectUser(user)
        if (detail.subjectId !== subjectId) return yield* new DirectoryUnavailable()
        return detail
      }),
  }
}
