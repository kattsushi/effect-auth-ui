import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import { createOrganizationRequests } from "./organization-client.ts"
import { OrganizationsPanel, createOrganizationsPanel } from "./organization-panel.ts"
import type { OrganizationsOptions } from "./organization-state.ts"

export function mountOrganizations(options?: OrganizationsOptions) {
  const root = document.getElementById("app")
  if (!root) return
  root.replaceChildren()
  BrowserHost.mount(
    options ? createOrganizationsPanel(options) : OrganizationsPanel,
    {},
    root,
  ).pipe(Layer.provide(createOrganizationRequests(options)), Layer.launch, Effect.runFork)
}
