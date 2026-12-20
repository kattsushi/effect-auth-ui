import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import { type AdminLocalization, createAdminRequests } from "./admin-client.ts"
import { AdminPanel, createAdminPanel } from "./admin-panel.ts"

export function mountAdmin(options?: AdminLocalization) {
  const root = document.getElementById("app")
  if (!root) return
  root.replaceChildren()
  BrowserHost.mount(options ? createAdminPanel(options) : AdminPanel, {}, root).pipe(
    Layer.provide(createAdminRequests(options)),
    Layer.launch,
    Effect.runFork,
  )
}
