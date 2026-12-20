import * as MutationHttp from "../../../registry/server/account/mutation-http.ts"
import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as HttpRouter from "effect/http/HttpRouter"
import { server } from "../src/server/server.ts"

const origin = "https://localhost:4173"

it("admits strict JSON mutations before running the operation and hides private failures", async () => {
  const { http, serve } = server({ origin, filename: ":memory:" })
  const post = MutationHttp.post(http, "/settings")
  let calls = 0
  const route = post("save", Schema.Struct({ label: Schema.String }), ({ label }) =>
    Effect.gen(function* () {
      calls++
      if (label === "fail") return yield* Effect.fail({ _tag: "StorageError", detail: "private" })
      return { label }
    }),
  )
  const handler = serve(
    HttpRouter.addAll([route]).pipe(http.middleware, Layer.provide(MutationHttp.transportErrors)),
  )
  const send = async (body: string, headers: Record<string, string> = {}) => {
    const response = await handler.fetch(
      new Request(`${origin}/settings/save`, {
        method: "POST",
        headers: {
          origin,
          "x-effect-auth-csrf": "1",
          "content-type": "application/json; charset=utf-8",
          ...headers,
        },
        body,
      }),
    )
    expect(response.headers.get("cache-control")).toBe("no-store")
    return [response.status, await response.json()]
  }
  try {
    const body = JSON.stringify({ label: "é" })
    const limit = body.padEnd(65_535)
    const invalid = [400, { error: "InvalidRequest" }]
    for (const value of ["{", '{"label":"x","actor":"forged"}', limit + " "])
      expect(await send(value)).toEqual(invalid)
    expect(await send(body, { "content-type": "text/plain" })).toEqual(invalid)
    for (const headers of [{ origin: "https://other.test" }, { "x-effect-auth-csrf": "" }])
      expect(await send(body, headers)).toEqual([403, { error: "Forbidden" }])
    expect(calls).toBe(0)
    expect(await send(limit)).toEqual([200, { label: "é" }])
    expect(await send('{"label":"fail"}')).toEqual([503, { error: "Unavailable" }])
    expect(calls).toBe(2)
  } finally {
    await handler.close()
  }
})
