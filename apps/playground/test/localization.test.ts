import { expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Localization from "../src/web/localization.ts"

it.effect("uses English without application configuration", () =>
  Effect.gen(function* () {
    expect((yield* Localization.Locale).toString()).toBe("en")
  }),
)

it.effect("isolates application locales across concurrent mounts and remounts", () =>
  Effect.gen(function* () {
    const read = Effect.gen(function* () {
      const locale = yield* Localization.Locale
      yield* Effect.yieldNow
      expect(yield* Localization.Locale).toBe(locale)
      return [locale.language, locale.toString()]
    })
    expect(
      yield* Effect.all(
        [
          read.pipe(Effect.provide(Localization.layer("es-ar"))),
          read.pipe(Effect.provide(Localization.layer("en-GB"))),
          read,
        ],
        { concurrency: "unbounded" },
      ),
    ).toEqual([
      ["es", "es-AR"],
      ["en", "en-GB"],
      ["en", "en"],
    ])
    expect(yield* read.pipe(Effect.provide(Localization.layer("es")))).toEqual(["es", "es"])
    expect(yield* read).toEqual(["en", "en"])
  }),
)

it("chooses the first supported browser preference and preserves its region", () => {
  expect(Localization.preferred(["fr", "bad_tag", "es-ar", "en"])).toBe("es-AR")
  expect(Localization.preferred(["en-GB", "es-MX"])).toBe("en-GB")
  expect(Localization.preferred([])).toBe("en")
  expect(Localization.preferred(["de-DE"])).toBe("en")
})
