import { portableApi } from "../../apps/example-uicontext/src/backend/portable.ts"
import { runtime } from "./runtime.ts"

const { Sandbox, worker } = runtime("uicontext", portableApi)
export { Sandbox }
export default worker
