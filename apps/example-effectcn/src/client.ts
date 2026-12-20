import { Card, CardContent, CardHeader, CardTitle } from "#ui/card"
import "./controls.css"
import "./account.css"
import "./admin.css"
import "./organizations.css"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import * as Html from "effect/ui/html/Html"
import { createHeader, focusCreate, paths } from "./header.ts"
import { initializeTheme, mountAppearance } from "./ui/auth/theme.ts"
import { mountOrganizationTabs } from "./ui/auth/organization-tabs.ts"
import { mountToasts, notify } from "./ui/auth/toasts.ts"
import { mountSettings } from "./ui/auth/settings.ts"
import { UserAvatar } from "./ui/auth/user-avatar.ts"
import * as String from "effect/String"
import * as Localization from "./ui/auth/localization.ts"
import { namespace, profile } from "./profile.ts"
import { makeAccountClient } from "./ui/auth/account/client.ts"
import { mountAccount } from "./ui/auth/account/mount.ts"
import { mountAdmin } from "./ui/auth/admin-mount.ts"
import { mountOrganizations } from "./ui/auth/organization-mount.ts"

function mountIdentity(
  app: HTMLElement,
  name: string,
  email: string,
  accountLabel: string,
  displayName: string,
  emailLabel: string,
) {
  const Identity = Html.component({
    name: "AccountIdentity",
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) =>
      h.main(
        Card(h).children(
          CardHeader(h).children(CardTitle(h).children(accountLabel)),
          CardContent(h, { class: "profile-summary" }).children(
            UserAvatar(h, { name, email }),
            h.dl(h.dt(displayName), h.dd(name), h.dt(emailLabel), h.dd(email)),
          ),
        ),
      ),
  })
  app.replaceChildren()
  const fiber = BrowserHost.mount(Identity, {}, app, {
    head: false,
    key: "account-identity",
  }).pipe(Layer.launch, Effect.runFork)
  window.addEventListener("pagehide", () => Effect.runFork(Fiber.interrupt(fiber)))
}

function organizationRoute(path: string) {
  const parts = path.split("/")
  const key = parts[2]
  const section = parts[3]
  if (
    parts.length !== 4 ||
    parts[0] !== "" ||
    parts[1] !== "organization" ||
    !key ||
    !/^@?[a-zA-Z0-9_-]+$/.test(key)
  )
    return
  if (section === "settings" || section === "people" || section === "roles")
    return { key, section } as const
  return undefined
}

function workspaceOptions(
  app: HTMLElement,
  route: NonNullable<ReturnType<typeof organizationRoute>>,
  spanish: boolean,
) {
  const container = document.createElement("div")
  container.className = "organization-page"
  const back = document.createElement("a")
  back.href = paths.organizations
  back.textContent = spanish ? "Organizaciones" : "Organizations"
  const tabs = document.createElement("div")
  app.before(container)
  container.append(back, tabs, app)
  let stop: (() => void) | undefined
  window.addEventListener("pagehide", () => stop?.())
  return {
    ...route,
    onReady(_organization: unknown, canEditRoles: boolean) {
      if (route.section === "roles" && !canEditRoles)
        return location.replace("/organization/" + route.key + "/settings")
      if (stop) return
      stop = mountOrganizationTabs(tabs, {
        label: spanish ? "Organización" : "Organization",
        current: route.section,
        items: [
          { id: "settings", label: spanish ? "Configuración" : "Settings" },
          ...(canEditRoles ? [{ id: "roles", label: "Roles" }] : []),
          { id: "people", label: spanish ? "Personas" : "People" },
        ],
        onPick(id) {
          if (id !== route.section) location.assign("/organization/" + route.key + "/" + id)
        },
      })
      requestAnimationFrame(() =>
        tabs.querySelector('[role="tabpanel"]:not([hidden])')?.setAttribute("aria-owns", app.id),
      )
    },
  }
}

const mount = Effect.gen(function* () {
  const selected = yield* Localization.Locale
  const locale = selected.toString()
  const spanish =
    selected.language === "es"
      ? yield* Effect.tryPromise(() => import("./spanish.ts")).pipe(
          Effect.orElseSucceed(() => undefined),
        )
      : undefined
  const notifications = document.createElement("div")
  notifications.id = "auth-toasts"
  document.body.append(notifications)
  const stopToasts = mountToasts(notifications, spanish ? "es" : "en")
  window.addEventListener("pagehide", stopToasts, { once: true })
  const query = new URLSearchParams(location.search)
  const app = document.getElementById("app")!
  const ids = ["account", "security", "organizations", "admin"] as const
  const legacy = location.pathname === "/"
  const home = legacy && !query.has("continue") && !query.has("register")
  const route = organizationRoute(location.pathname)
  const target = route
    ? "organizations"
    : ids.find(
        (id) =>
          paths[id] === location.pathname ||
          (legacy && (id === "organizations" || id === "admin") && query.has(id)),
      )
  const destination = query.get("continue") ?? ""
  const next = ids.find((id) => id === destination)
  const continuation = organizationRoute(destination) ? destination : next
  const client = makeAccountClient(profile, { baseUrl: location.origin })
  const copy = spanish?.accountEs
  const header = createHeader(
    app,
    spanish,
    continuation ? "?continue=" + encodeURIComponent(continuation) : "",
    () => {
      header.clear()
      app.hidden = true
      app.closest<HTMLElement>(".settings-page")?.setAttribute("hidden", "")
      header.notice.textContent = copy?.host.signingOut ?? "Signing out…"
      return client.operations.pipe(
        Effect.flatMap((account) => account.signOut()),
        Effect.provide(client.layerFetch),
        Effect.orElseSucceed(() => ({ _tag: "SignOutUnconfirmed" }) as const),
        Effect.map((result) => {
          if (result._tag === "SignedOut") return location.replace("/auth/sign-in")
          if (result._tag === "StillSignedIn") {
            // Restore from the server rather than revealing a stale private panel.
            history.replaceState({ retrySignOut: true }, "")
            return location.reload()
          } else
            header.notice.textContent =
              copy?.requests.logoutFailed ??
              "Sign-out wasn't confirmed. Check your session before leaving."
        }),
      )
    },
  )
  const login =
    (legacy ? "/" : "/auth/sign-in") +
    "?continue=" +
    (route ? encodeURIComponent(location.pathname) : target)
  const accountLabel = spanish ? "Cuenta" : "Account"
  function settings(current: string) {
    const layout = document.createElement("div")
    layout.className = "settings-page"
    const nav = document.createElement("div")
    app.before(layout)
    layout.append(nav, app)
    const stop = mountSettings(nav, {
      onPick: (href) => location.assign(href),
      label: spanish ? "Configuración" : "Settings",
      current,
      items: [
        { id: "account", label: accountLabel, href: paths.account },
        { id: "security", label: spanish ? "Seguridad" : "Security", href: paths.security },
        {
          id: "organizations",
          label: spanish?.organizationEs.host.title ?? "Organizations",
          href: paths.organizations,
        },
      ],
    })
    window.addEventListener("pagehide", stop)
  }
  if (target && target !== "security") {
    const session = yield* client.operations.pipe(
      Effect.flatMap((account) => account.restore()),
      Effect.provide(client.layerFetch),
      Effect.orElseSucceed(() => undefined),
    )
    if (session?._tag !== "Authenticated") return location.replace(login)
    const onMemberships = header.render(session.claims, target === "organizations", route?.key)
    if (target === "admin")
      return mountAdmin({
        onNotice: notify,
        locale,
        ...(spanish ? { messages: spanish.adminEs } : {}),
        introduction: spanish ? "Usa solo cuentas ficticias." : "Use fictional accounts only.",
      })
    if (!route) settings(target)
    if (target === "organizations") {
      window.addEventListener("hashchange", () => focusCreate(app))
      let initial = true
      let memberships = new Set<string>()
      return mountOrganizations({
        onNotice: notify,
        ...(route ? { workspace: workspaceOptions(app, route, !!spanish) } : {}),
        onManage(organization) {
          const key =
            organization.slug && memberships.has(organization.organizationId)
              ? "@" + organization.slug
              : organization.organizationId
          location.assign(
            "/organization/" + encodeURIComponent(key).replace(/^%40/, "@") + "/settings",
          )
        },
        onMemberships(list) {
          memberships = new Set(list.organizations.map((o) => o.organizationId))
          onMemberships(list)
          if (initial) requestAnimationFrame(() => focusCreate(app))
          initial = false
        },
        api: profile.AuthApi,
        locale,
        ...(spanish ? { messages: spanish.organizationEs } : {}),
        introduction: spanish ? "Usa solo datos ficticios." : "Use fictional data only.",
        globalSearch: true,
        roleEditor: true,
      })
    }
    const identity = document.createElement("div")
    const appearance = document.createElement("div")
    app.replaceChildren(identity, appearance)
    const stopAppearance = mountAppearance(appearance, !!spanish)
    window.addEventListener("pagehide", stopAppearance)
    mountIdentity(
      identity,
      session.claims.displayName,
      session.claims.email,
      spanish ? "Perfil de usuario" : "User Profile",
      copy?.session.displayName ?? "Display name",
      copy?.session.email ?? "Email",
    )
    return
  }
  let loggingOut = false
  mountAccount({
    onNotice: notify,
    minimumPasswordLength: 15,
    switchHref: (screen) => {
      if (legacy) return undefined
      const path = screen === "register" ? "/auth/sign-up" : "/auth/sign-in"
      return destination ? path + "?continue=" + encodeURIComponent(destination) : path
    },
    initialScreen:
      location.pathname === "/auth/sign-up" || (legacy && query.has("register"))
        ? "register"
        : "login",
    onLogoutStart() {
      loggingOut = true
      header.clear()
    },
    onRequestSettled(screen) {
      if (screen === "dashboard") return
      if (screen === "login" && location.pathname === "/auth/sign-up")
        history.replaceState(null, "", "/auth/sign-in" + location.search)
      if (target === "security") return location.replace(loggingOut ? "/auth/sign-in" : login)
      header.render(undefined, false, undefined, home && screen === "login")
    },
    onAuthenticated(claims) {
      if (target === "security") {
        if (!loggingOut) settings(target)
      } else if (organizationRoute(destination)) return location.replace(destination)
      else if (next)
        return location.replace(
          legacy && (next === "admin" || next === "organizations") ? "/?" + next : paths[next],
        )
      else if (!home) return location.replace(paths.account)
      loggingOut = false
      header.render(claims, false, undefined, home && !target)
    },
    namespace,
    locale,
    messages: {
      ...spanish?.accountEs,
      signUp: {
        ...spanish?.accountEs.signUp,
        shortPassword: spanish ? "Usa al menos 15 caracteres." : "Use at least 15 characters.",
      },
      host: {
        ...spanish?.accountEs.host,
        ...(target === "security"
          ? { dashboard: spanish ? "Sesión actual" : "Current session" }
          : {}),
        passwordHint: spanish
          ? "Usa al menos 15 caracteres para la contraseña."
          : "Use at least 15 characters for your password.",
      },
    },
  })
})

// A page restored from the back-forward cache may predate sign-out.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload()
})

window.addEventListener("pagehide", initializeTheme(), { once: true })
const root = document.documentElement
if (root.hasAttribute("data-browser-locale")) {
  root.lang = Localization.preferred(navigator.languages)
  if (String.startsWith(root.lang, "es")) document.title = "Cuenta"
}
Effect.try(() => Localization.layer(root.lang)).pipe(
  Effect.matchEffect({
    onFailure: () => mount,
    onSuccess: (layer) => mount.pipe(Effect.provide(layer)),
  }),
  Effect.runFork,
)
