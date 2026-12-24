import worker from "../workers/effectcn.ts"
import { privatePreview } from "./index.mjs"

export { Sandbox } from "../workers/effectcn.ts"

// No default handler until a reviewed stack supplies private browser assets.
export function createPreview(label, assets) {
  return privatePreview("effectcn", label, worker, assets)
}
