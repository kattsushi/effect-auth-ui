import worker from "../workers/uicontext.ts"
import { privatePreview } from "./index.mjs"

export { Sandbox } from "../workers/uicontext.ts"

// No default handler until a reviewed stack supplies private browser assets.
export function createPreview(label, assets) {
  return privatePreview("uicontext", label, worker, assets)
}
