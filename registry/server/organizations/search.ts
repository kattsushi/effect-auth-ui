import type * as MutationHttp from "../account/mutation-http.ts"
import * as HttpSearch from "./http-search.ts"
import * as Search from "@effect-auth-ui/organizations/Search"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type { Options } from "./membership.ts"

export const makeSearch = Search.make

// This grant is independent of membership and never enrolls the caller.
export const searchRoutes = <I, E extends { readonly _tag: string }, R>(
  http: MutationHttp.ProtectedHttp<I>,
  options: Options<E, R>,
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const organizations = yield* makeSearch(options)
      return HttpSearch.routes(http, { organizations })
    }),
  )
