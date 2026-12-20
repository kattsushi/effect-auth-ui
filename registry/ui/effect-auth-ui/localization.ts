import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

/** Resolve once per mount. Never infer a user's language from the host machine. */
export const Locale = Context.Reference<Intl.Locale>("@effect-auth-ui/Locale", {
  defaultValue: () => new Intl.Locale("en"),
})

/** The application supplies a BCP 47 tag. Preserve its region for date formatting. */
export const layer = (locale: string) => Layer.succeed(Locale, new Intl.Locale(locale))

const parseLocale = Option.liftThrowable((tag: string) => new Intl.Locale(tag))

/** Match application catalogs in preference order, without reading host globals. */
export const preferred = (languages: ReadonlyArray<string>) =>
  Array.findFirst(languages, (tag) =>
    parseLocale(tag).pipe(
      Option.filter(({ language }) => language === "en" || language === "es"),
      Option.map((locale) => locale.toString()),
    ),
  ).pipe(Option.getOrElse(() => "en"))
