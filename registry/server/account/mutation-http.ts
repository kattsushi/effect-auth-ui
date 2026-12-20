import type { Http } from "@yielded/auth"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import type * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"

const json = (body: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

const invalid = () => ({ _tag: "InvalidRequest" }) as const
const badRequest = () => json({ error: "InvalidRequest" }, 400)

/** Apply outside Yielded middleware to feature routes only, never to the auth contract. */
export const transportErrors = HttpRouter.middleware((effect) =>
  effect.pipe(
    Effect.map((response) =>
      response.status === 400 || response.status === 413 ? badRequest() : response,
    ),
  ),
).layer

// Keep the account identifier: Yielded's middleware requires the live account service.
export type ProtectedHttp<I> = Pick<
  ReturnType<
    typeof Http.make<
      I,
      never,
      never,
      never,
      Record<never, never>,
      never,
      never,
      Http.AuthHttpOptions
    >
  >,
  "protect" | "middleware"
> & { readonly layer: Layer.Layer<I, unknown, unknown> }

type Failure = { readonly _tag: string; readonly reason?: unknown }
export type ErrorResponse = { readonly status: 400 | 403 | 404 | 409; readonly error: string }

const failure = (cause: Failure, onError?: (cause: Failure) => ErrorResponse | undefined) => {
  switch (cause._tag) {
    case "InvalidRequest":
      return badRequest()
    case "AuthenticationRequired":
      return json({ error: cause._tag }, 401)
    case "HookDenied":
      return json({ error: "Forbidden" }, 403)
    case "PermissionDenied":
      return json({ error: cause._tag }, 403)
    default: {
      const response = onError?.(cause)
      return response
        ? json({ error: response.error }, response.status)
        : json({ error: "Unavailable" }, 503)
    }
  }
}

const readBody = <A>(schema: Schema.Decoder<A>) => {
  const decode = HttpServerRequest.schemaBodyJson(schema, { onExcessProperty: "error" })
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    if (!/^application\/json\s*(?:;|$)/iu.test(request.headers["content-type"] ?? ""))
      return yield* Effect.fail(invalid())
    return yield* decode.pipe(
      Effect.provideService(HttpServerRequest.MaxBodySize, ByteSize.kibibytes(64)),
      Effect.mapError(invalid),
    )
  })
}

/** Yielded admits the mutation; the operation must authenticate and authorize each request. */
export const post =
  (
    http: Pick<ReturnType<typeof Http.make>, "protect">,
    prefix: `/${string}`,
    onError?: (cause: Failure) => ErrorResponse | undefined,
  ) =>
  <A, E extends Failure, R>(
    name: string,
    schema: Schema.Decoder<A>,
    run: (body: A) => Effect.Effect<unknown, E, R>,
  ) =>
    HttpRouter.route(
      "POST",
      `${prefix}/${name}`,
      readBody(schema).pipe(
        Effect.flatMap(run),
        http.protect,
        Effect.map((body) => json(body)),
        Effect.catch((error) => Effect.succeed(failure(error, onError))),
      ),
    )
