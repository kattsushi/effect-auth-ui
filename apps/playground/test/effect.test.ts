import { assert, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"

it.effect("uses the Effect test clock without waiting in real time", () =>
  Effect.gen(function* () {
    const start = yield* Clock.currentTimeMillis
    yield* TestClock.adjust("1 second")
    assert.strictEqual((yield* Clock.currentTimeMillis) - start, 1000)
  }),
)
