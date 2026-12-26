import { portableApi as effectcn } from "../../apps/example-effectcn/src/backend/portable.ts"
import { portableApi as uicontext } from "../../apps/example-uicontext/src/backend/portable.ts"
import { sharedRuntime } from "./runtime.ts"

const { Sandbox, worker } = sharedRuntime({ effectcn, uicontext })
export { Sandbox }
export default worker
