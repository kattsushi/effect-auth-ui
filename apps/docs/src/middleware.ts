import { defineMiddleware } from "astro:middleware"
import { archiveHtml } from "./doc-versions"

export const onRequest = defineMiddleware(async (_, next) => {
  const response = await next()
  const base = import.meta.env.BASE_URL
  if (base === "/" || !response.headers.get("content-type")?.includes("text/html")) return response

  return new Response(archiveHtml(await response.text(), base), response)
})
