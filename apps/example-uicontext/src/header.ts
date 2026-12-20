import "./header.css"
import { initializeLayout, mountLayout } from "./layout.ts"
import { selectTheme } from "./ui/auth/theme.ts"
import { mountThemeSwitcher } from "./ui/auth/theme-switcher.ts"
import * as Effect from "effect/Effect"
import type { fields } from "./ui/auth/account/profile.ts"
import { mountOrganizationSelector } from "./ui/auth/organization-selector.ts"
import { mountUserButton } from "./ui/auth/user-button.ts"
import {
  type List,
  listMemberships,
  selectOrganization,
} from "./ui/auth/organization-membership-client.ts"
import type * as Spanish from "./spanish.ts"

export const paths = {
  account: "/settings/account",
  security: "/settings/security",
  organizations: "/settings/organizations",
  admin: "/admin/users",
}

export function focusCreate(app: HTMLElement) {
  if (location.hash !== "#create" || location.pathname !== paths.organizations) return
  const field = app.querySelector<HTMLInputElement>(".org-create input")
  const open = app.querySelector<HTMLButtonElement>('.org-create button[aria-expanded="false"]')
  if (field?.disabled || open?.disabled) requestAnimationFrame(() => focusCreate(app))
  else if (field) field.focus()
  else open?.click()
}

export function createHeader(
  app: HTMLElement,
  spanish: typeof Spanish | undefined,
  continuation: string,
  signOut: () => Effect.Effect<void>,
) {
  initializeLayout()
  const bar = document.createElement("header")
  bar.className = "site-header"
  const brand = document.createElement("a")
  brand.href = "/"
  brand.textContent = "Effect Auth UI"
  const notice = document.createElement("span")
  notice.setAttribute("aria-live", "polite")
  bar.append(brand, notice)
  app.before(bar)
  const copy = spanish?.accountEs
  let stopUser: (() => void) | undefined
  let stopSelector: (() => void) | undefined

  function clear() {
    stopUser?.()
    stopSelector?.()
    stopUser = stopSelector = undefined
    bar.replaceChildren(brand, notice)
    notice.textContent = ""
  }

  function render(
    claims?: typeof fields.claims.Type,
    panel = false,
    workspaceKey?: string,
    home = false,
  ) {
    clear()
    if (claims && history.state?.retrySignOut) {
      history.replaceState(null, "")
      notice.textContent =
        copy?.requests.stillSignedIn ?? "You're still signed in. Try signing out again."
    }
    const selector = document.createElement("div")
    bar.append(selector)
    if (!claims) {
      stopSelector = mountOrganizationSelector(selector, {
        label: spanish ? "Organización" : "Organization",
        items: [],
        onPick: () => {},
      })
    }
    const actions = claims
      ? [
          { id: "settings", label: spanish ? "Configuración" : "Settings" },
          { id: "admin", label: spanish?.adminEs.title ?? "Administration" },
        ]
      : [
          { id: "login", label: copy?.host.login ?? "Sign in" },
          { id: "register", label: copy?.host.register ?? "Sign Up" },
        ]

    const landing = home ? document.createElement("main") : undefined
    if (landing) {
      landing.className = "account-home"
      app.hidden = true
      app.before(landing)
    }
    const account = document.createElement("div")
    bar.append(account)
    function button(root: HTMLElement, variant: "icon" | "full") {
      return mountUserButton(root, {
        variant,
        guestLabel: spanish ? "Cuenta" : "Account",
        label: spanish ? "Menú de cuenta" : "Account menu",
        signOut: copy?.session.signOut ?? "Sign out",
        ...(claims ? { user: { name: claims.displayName, email: claims.email } } : {}),
        items: actions,
        mountTheme(root) {
          const layout = document.createElement("div")
          const theme = document.createElement("div")
          root.append(layout, theme)
          const stopLayout = mountLayout(layout, !!spanish)
          const stopTheme = mountThemeSwitcher(theme, {
            value: document.documentElement.dataset["preference"] ?? "system",
            spanish: !!spanish,
            onChange: selectTheme,
          })
          return () => {
            stopTheme()
            stopLayout()
          }
        },
        onPick(id) {
          if (!claims)
            return location.assign(
              (id === "register" ? "/auth/sign-up" : "/auth/sign-in") + continuation,
            )
          if (id === "sign-out") {
            Effect.runFork(signOut())
            return
          }
          if (id === "settings") location.assign(paths.account)
          if (id === "admin") location.assign(paths.admin)
        },
      })
    }
    const unmount = button(account, "icon")
    const unmountFull = landing && button(landing, "full")
    stopUser = () => {
      unmountFull?.()
      landing?.remove()
      unmount()
    }

    function failed() {
      if (selector.isConnected)
        notice.textContent = spanish
          ? "No se pudo confirmar la organización. Recarga la página."
          : "Unable to confirm the organization. Reload to try again."
    }
    function onMemberships({ current: selected, organizations }: typeof List.Type) {
      if (!selector.isConnected || app.inert) return
      stopSelector?.()
      const root = document.createElement("div")
      selector.replaceChildren(root)
      // A workspace URL can describe a membership without changing the session.
      // A directory result is not a membership and never becomes the active identity.
      const current =
        organizations.find(
          (org) =>
            org.organizationId === workspaceKey || (org.slug && "@" + org.slug === workspaceKey),
        ) ?? selected
      const personal = spanish ? "Cuenta personal" : "Personal account"
      const person = claims?.displayName || personal
      const settingsFor = (org: typeof current) => {
        if (!org) return paths.account
        const key = org.slug
          ? "@" + encodeURIComponent(org.slug)
          : encodeURIComponent(org.organizationId)
        return "/organization/" + key + "/settings"
      }
      stopSelector = mountOrganizationSelector(root, {
        label: current?.name ?? person,
        current: current ? "org:" + current.organizationId : "personal",
        items: [
          { id: "personal", label: person },
          ...organizations.map(({ organizationId, name }) => ({
            id: "org:" + organizationId,
            label: name,
          })),
          { id: "create", label: spanish?.organizationEs.create.create ?? "Create organization" },
          { id: "manage", label: spanish ? "Administrar" : "Manage" },
        ],
        onPick(id) {
          if (!root.isConnected || app.inert) return
          if (
            id === "create" &&
            location.pathname === paths.organizations &&
            location.hash === "#create"
          ) {
            requestAnimationFrame(() => focusCreate(app))
            return
          }
          if (id === "manage") return location.assign(settingsFor(current))
          if (id === "create") return location.assign(paths.organizations + "#create")
          const organization = organizations.find((o) => "org:" + o.organizationId === id)
          if (!organization && id !== "personal") return
          const target = organization?.organizationId ?? null
          const destination = settingsFor(organization ?? null)
          if (target === (selected?.organizationId ?? null)) return location.assign(destination)
          app.inert = selector.inert = true
          notice.textContent = spanish ? "Cambiando de cuenta…" : "Switching accounts…"
          selectOrganization(target).pipe(
            Effect.match({
              onFailure: failed,
              onSuccess: () => {
                if (root.isConnected) location.assign(destination)
              },
            }),
            Effect.runFork,
          )
        },
      })
    }
    if (claims && !panel)
      listMemberships.pipe(
        Effect.match({ onFailure: failed, onSuccess: onMemberships }),
        Effect.runFork,
      )
    return onMemberships
  }
  window.addEventListener("pagehide", clear)
  return { render, clear, notice }
}
