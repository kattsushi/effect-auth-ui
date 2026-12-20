import type { AdminLocalization as PanelLocalization } from "../../../../registry/ui/effect-auth-ui/admin/admin-client.ts"
import type { mountAdmin } from "../../../../registry/ui/effect-auth-ui/admin/admin-mount.ts"

const navigation = { fictional: "Use fictional accounts only.", back: "Back to account" }
export interface AdminLocalization extends PanelLocalization {
  readonly messages?: NonNullable<PanelLocalization["messages"]> & Partial<typeof navigation>
}

export function mountDemo(
  mount: typeof mountAdmin,
  account: () => void,
  localization: AdminLocalization = {},
) {
  const text = { ...navigation, title: "Administration", ...localization.messages }
  const root = document.getElementById("app")
  if (!root) return
  const admin = new URLSearchParams(location.search).has("admin")
  const link = document.createElement("a")
  link.href = admin ? "/" : "/?admin"
  link.className = "demo-link"
  link.textContent = admin ? text.back : text.title
  root.before(link)
  if (!admin) return account()
  mount({ ...localization, introduction: text.fictional })
}
