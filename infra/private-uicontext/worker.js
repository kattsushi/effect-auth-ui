import worker from "../workers/uicontext.ts"
import { protect } from "./access.js"
import assets from "./dist/web.js"

export { Sandbox } from "../workers/uicontext.ts"
export default protect(worker, assets)
