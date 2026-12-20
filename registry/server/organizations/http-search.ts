import * as MutationHttp from "../account/mutation-http.ts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Organizations from "@effect-auth-ui/organizations"
import { post, type Operation } from "./http-internal.ts"

export type Operations<R> = {
  readonly search: (query: string) => Operation<ReadonlyArray<Organizations.Organization>, R>
}

export type Options<R> = {
  readonly organizations: Operations<R>
}

export const routes = <I, R>(
  http: MutationHttp.ProtectedHttp<I>,
  { organizations }: Options<R>,
) => {
  const org = post(http)

  return HttpRouter.addAll([
    org("search", Schema.Struct({ query: Schema.String }), ({ query }) =>
      organizations.search(query).pipe(Effect.map((organizations) => ({ organizations }))),
    ),
  ]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors))
}
