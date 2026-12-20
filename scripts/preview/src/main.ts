import "./theme.ts"
import "./layout.css"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as BrowserHost from "effect/ui/html/BrowserHost"
import { fixtures, Preview } from "./account-preview.ts"
import { previewControl } from "./components.ts"

const view = new URLSearchParams(window.location.search).get("view")
function initialScreen() {
  if (view === "sign-up") return fixtures.register
  if (view === "session") return fixtures.session
  return fixtures.login
}
const root = document.getElementById("app")!
if (!previewControl(root, view)) {
  BrowserHost.mount(Preview, initialScreen().props, root).pipe(Layer.launch, Effect.runFork)
}
