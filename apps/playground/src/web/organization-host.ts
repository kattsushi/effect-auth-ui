import type { mountOrganizations } from "../../../../registry/ui/effect-auth-ui/organizations/organization-mount.ts"
import type { OrganizationsOptions } from "../../../../registry/ui/effect-auth-ui/organizations/organization-state.ts"

type Messages = NonNullable<OrganizationsOptions["messages"]>
export interface OrganizationLocalization {
  readonly locale?: string
  readonly messages?: Messages & {
    readonly host?: { readonly demo?: string; readonly back?: string }
  }
}

export function mountOrganizationDemo(
  mount: typeof mountOrganizations,
  fallback: () => void,
  api: NonNullable<OrganizationsOptions["api"]>,
  { locale = "en", messages = {} }: OrganizationLocalization = {},
) {
  const root = document.getElementById("app")
  if (!root) return
  const copy = {
    title: "Organizations",
    back: "Back to account",
    demo: "Use fictional data only.",
    ...messages?.host,
  }
  const open = new URLSearchParams(location.search).has("organizations")
  const link = document.createElement("a")
  link.href = open ? "/" : "/?organizations"
  link.textContent = open ? copy.back : copy.title
  link.className = "demo-link"
  root.before(link)
  if (!open) return fallback()
  mount({ api, locale, messages, introduction: copy.demo, globalSearch: true, roleEditor: true })
}
