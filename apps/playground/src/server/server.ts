import { Http, WebCrypto } from "@yielded/auth"
import type { SubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as SqlClient from "effect/sql/SqlClient"
import {
  account,
  claims,
  databaseLayer,
  initialize,
  persistence,
  makePolicy,
  verifiedEmail,
  type ServerOptions,
} from "./auth.ts"

export type { ServerOptions }

export const directory = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const { requireSession } = yield* account
  const isActive = (id: SubjectId) =>
    sql`SELECT 1 FROM members WHERE id = ${id} AND status = 'active'`.pipe(
      Effect.map((rows) => rows.length === 1),
    )
  return {
    requireSession,
    isActive,
    verifiedEmail: (id: SubjectId) =>
      verifiedEmail(id).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
  }
})

const authHttp = (origin: string) => Http.make(account, { origin })
export type AuthHttp = ReturnType<typeof authHttp>

export function server(options: ServerOptions) {
  const { origin, delivery, verificationMessages } = options
  const http = authHttp(origin)
  const services = Layer.mergeAll(
    persistence,
    claims,
    makePolicy(delivery, verificationMessages),
    initialize,
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(databaseLayer(options), WebCrypto.layer, HttpServer.layerServices),
    ),
  )
  const runtime = http.layer.pipe(Layer.provideMerge(services))
  const serve = <E>(
    features: Layer.Layer<never, E, Layer.Success<typeof runtime> | HttpRouter.HttpRouter>,
  ) => {
    const routes = Layer.merge(http.routes(), features).pipe(Layer.provide(runtime))
    const { handler, dispose } = HttpRouter.toWebHandler(routes, { disableLogger: true })
    return { fetch: (request: Request): Promise<Response> => handler(request), close: dispose }
  }
  return { http, serve }
}
