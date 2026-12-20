import * as Effect from "effect/Effect"
import type { mountAccount } from "../../../../registry/ui/effect-auth-ui/account/mount.ts"
import type { makeProfile } from "../../../../registry/ui/effect-auth-ui/account/profile.ts"
import { mountDemo } from "./admin.ts"
import { mountOrganizationDemo } from "./organization-host.ts"
import * as Localization from "./localization.ts"

// Resolve one snapshot for the entire application, including navigation and requests.
export function mountExample(
  account: { readonly makeProfile: typeof makeProfile; readonly mountAccount: typeof mountAccount },
  mountAdmin: Parameters<typeof mountDemo>[0],
  mountOrganizations: Parameters<typeof mountOrganizationDemo>[0],
) {
  const namespace = "playground"
  const mount = Effect.gen(function* () {
    const selected = yield* Localization.Locale
    const locale = selected.toString()
    const spanish =
      selected.language === "es"
        ? yield* Effect.tryPromise(() => import("./spanish.ts")).pipe(
            Effect.orElseSucceed(() => undefined),
          )
        : undefined
    const dates = locale === "en" ? {} : { locale }
    const showAccount = () =>
      account.mountAccount({
        namespace,
        locale,
        messages: {
          ...spanish?.accountEs,
          host: {
            passwordHint: "Use at least 15 characters for your password.",
            ...spanish?.accountEs.host,
            footer: spanish ? "Usa solo datos de prueba" : "Use test details only",
          },
        },
      })
    const showAdmin = () =>
      mountDemo(mountAdmin, showAccount, spanish ? { locale, messages: spanish.adminEs } : dates)
    mountOrganizationDemo(
      mountOrganizations,
      showAdmin,
      account.makeProfile(namespace).AuthApi,
      spanish ? { locale, messages: spanish.organizationEs } : { locale },
    )
  })
  const root = document.documentElement
  if (root.hasAttribute("data-browser-locale")) {
    root.lang = Localization.preferred(navigator.languages)
    if (root.lang.startsWith("es")) document.title = "Cuenta"
  }
  const configured = Effect.try(() => Localization.layer(root.lang)).pipe(
    Effect.matchEffect({
      onFailure: () => mount,
      onSuccess: (layer) => mount.pipe(Effect.provide(layer)),
    }),
  )
  Effect.runFork(configured)
}
