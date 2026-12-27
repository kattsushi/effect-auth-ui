import { portableApi } from "../../apps/example-uicontext/src/backend/portable.ts"
import { publicUiContextPreview } from "./runtime.ts"

const { Sandbox, worker } = publicUiContextPreview(portableApi)
export { Sandbox }
export default worker
