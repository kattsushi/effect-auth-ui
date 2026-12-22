import { portableApi } from "../../apps/example-effectcn/src/backend/portable.ts"
import { runtime } from "./runtime.ts"

const { Sandbox, worker } = runtime("effectcn", portableApi)
export { Sandbox }
export default worker
