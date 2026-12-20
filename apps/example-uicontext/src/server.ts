import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as HtmlServerHttp from "effect/ui/html/HtmlServerHttp"
import { document } from "virtual:effect/ui/document"
import { App, Routes } from "./app.ts"

export const prerender = ["/"]

export default HtmlServerHttp.layerHttp(App, {
  routes: Routes,
  document,
  base: import.meta.env.BASE_URL,
}).pipe(Layer.provide(FetchHttpClient.layer))
