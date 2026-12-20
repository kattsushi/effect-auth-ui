import type { IncomingMessage, ServerResponse } from "node:http"

type Handler = (request: Request) => Promise<Response>

const isPage = (path: string) =>
  /^\/(auth\/(sign-in|sign-up)|settings\/(account|security|organizations)|admin\/users|organization\/@?[a-zA-Z0-9_-]+\/(settings|people|roles))$/.test(
    path,
  )

async function readBody(req: IncomingMessage) {
  let body = ""
  for await (const chunk of req.setEncoding("utf8").iterator({ destroyOnReturn: false })) {
    body += chunk
    if (body.length > 32768) return null
  }
  return body
}

export function middleware(
  origin: string,
  handle: Handler,
  document?: (header?: string) => string,
  language?: string,
) {
  const { host } = new URL(origin)
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if ((req.headers[":authority"] ?? req.headers.host) !== host) {
      res.writeHead(403).end()
      return
    }
    const url = req.url ?? "/"
    const path = url.split("?", 1)[0] ?? ""
    // Never fall back to the SPA for private host resources.
    if (
      /^\/(?:\.data|\.cache(?!\/vite\/deps\/)|src\/(?:auth|backend)|src\/(?:launch|serve)\.ts)(?:\/|$)/.test(
        path,
      )
    ) {
      res.writeHead(404).end()
      return
    }
    if (req.method === "GET" && (isPage(path) || path === "/" || path === "/index.html")) {
      if (!document) return next()
      res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          ...(language === "auto" ? { Vary: "Accept-Language" } : {}),
          "Cache-Control": "no-store",
        })
        .end(document(req.headers["accept-language"]))
      return
    }
    if (!path.startsWith("/auth/")) return next()
    res.setHeader("Cache-Control", "no-store")
    const method = req.method
    if (method !== "GET" && method !== "POST") {
      res.writeHead(405).end()
      return
    }
    if ((method === "POST" || req.headers.origin !== undefined) && req.headers.origin !== origin) {
      res.writeHead(403).end()
      return
    }
    try {
      const headers = new Headers()
      for (const [key, value] of Object.entries(req.headers)) {
        if (!key.startsWith(":") && typeof value === "string") headers.set(key, value)
      }
      const body = method === "POST" ? await readBody(req) : undefined
      if (body === null) {
        res.writeHead(413).end()
        return
      }
      const response = await handle(
        new Request(origin + url, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      )
      const bytes = await response.arrayBuffer()
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") res.setHeader(key, value)
      })
      const cookies = response.headers.getSetCookie()
      if (cookies.length) res.setHeader("set-cookie", cookies)
      res.writeHead(response.status).end(Buffer.from(bytes))
    } catch {
      res.writeHead(500).end()
    }
  }
}
