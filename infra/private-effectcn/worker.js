import worker from "../workers/effectcn.ts"
import assets from "./dist/web.js"
import { privateEffectcn } from "./pilot.js"

export { Sandbox } from "../workers/effectcn.ts"
export default privateEffectcn(worker, assets)
