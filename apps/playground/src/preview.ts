import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import basicSsl from "@vitejs/plugin-basic-ssl"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Function from "effect/Function"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { type Connect, preview } from "vite"
import * as Localization from "./web/localization.ts"

type Handler = (request: Request) => Promise<Response>
type Incoming = Parameters<Connect.NextHandleFunction>[0]

const readBody = (req: Incoming) =>
  Stream.fromAsyncIterable<unknown, number>(req.setEncoding("utf8"), () => 400).pipe(
    Stream.runFoldEffect(
      () => "",
      (body, chunk) =>
        typeof chunk === "string" && body.length + chunk.length <= 32768
          ? Effect.succeed(body + chunk)
          : Effect.fail(413),
    ),
  )

const dispatch = Effect.fnUntraced(function* (req: Incoming, origin: string, handle: Handler) {
  const method = req.method ?? "GET"
  if (method !== "GET" && method !== "POST") return yield* Effect.fail(405)
  if ((method === "POST" || req.headers.origin !== undefined) && req.headers.origin !== origin) {
    return yield* Effect.fail(403)
  }

  const headers = new Headers()
  for (const [name, value] of Record.toEntries(req.headers)) {
    if (!String.startsWith(name, ":") && typeof value === "string") headers.set(name, value)
  }
  const body = method === "POST" ? yield* readBody(req) : undefined
  return yield* Effect.tryPromise({
    try: () =>
      handle(
        new Request(origin + req.url, { method, headers, ...(body === undefined ? {} : { body }) }),
      ),
    catch: () => 500,
  })
})

export const examples = {
  "example-uicontext": { host: "uicontext.localhost", port: 4175 },
  "example-effectcn": { host: "effectcn.localhost", port: 4176 },
} as const

type Example = keyof typeof examples

const languageRange = /^([a-z0-9-]+|\*)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/iu

const parseRange = (part: string) =>
  String.match(String.trim(part), languageRange).pipe(
    Option.map(([, tag = "", quality = "1"]) => ({
      tag: String.toLowerCase(tag),
      quality: Number(quality),
    })),
  )

const byQuality = Order.mapInput(
  Order.flip(Order.Number),
  (range: { readonly quality: number }) => range.quality,
)

// Equal weights keep the sender's order. A wildcard cannot override an explicit exclusion.
function requestLocale(header: string) {
  const ranges = Function.pipe(String.split(header, ","), Array.map(parseRange), Array.getSomes)
  const wildcard = Array.filter(
    ["en", "es"],
    (tag) => !Array.some(ranges, (range) => range.tag === tag),
  )
  return Function.pipe(
    ranges,
    Array.filter(({ quality }) => quality > 0),
    Array.sort(byQuality),
    Array.flatMap(({ tag }) => (tag === "*" ? wildcard : [tag])),
    Localization.preferred,
  )
}

async function initialDocument(example: Example | undefined, language: string) {
  const root = example ? "../../" + example + "/" : "../"
  const html = await readFile(new URL(root + "dist/index.html", import.meta.url), "utf8")
  const browser = html.replace('<html lang="en">', '<html lang="en" data-browser-locale>')
  const spanish = html
    .replace("<title>Account</title>", "<title>Cuenta</title>")
    .replace("Loading account…", "Cargando la cuenta…")
    .replace("Checking session…", "Comprobando la sesión…")
  return (header?: string) => {
    if (language === "browser" || (language === "auto" && !header)) return browser
    const tag =
      language === "auto" ? requestLocale(header ?? "") : Localization.preferred([language])
    const shell = String.startsWith(tag, "es") ? spanish : html
    return shell.replace('<html lang="en">', `<html lang="${tag}">`)
  }
}

export async function serve(port: number, handle: Handler, example?: Example, language?: string) {
  const document = language ? await initialDocument(example, language) : undefined
  // Cookies are scoped by hostname, not port. Listen only on loopback.
  const host = example ? examples[example].host : "127.0.0.1"
  const origin = `https://${host}:${port}`
  return preview({
    configFile: false,
    ...(example ? { root: fileURLToPath(new URL("../../" + example + "/", import.meta.url)) } : {}),
    cacheDir: ".cache/vite",
    preview: { host: "127.0.0.1", port, strictPort: true, cors: false },
    plugins: [
      basicSsl(),
      {
        name: "playground-auth",
        configurePreviewServer(server) {
          server.middlewares.use(authMiddleware(origin, handle, document, language, example))
        },
      },
    ],
  })
}

export function authMiddleware(
  origin: string,
  handle: Handler,
  document?: (header?: string) => string,
  language?: string,
  example?: Example,
): Connect.NextHandleFunction {
  const { host } = new URL(origin)
  return (req, res, next) => {
    if ((req.headers[":authority"] ?? req.headers.host) !== host) {
      res.writeHead(403).end()
      return
    }
    // Only named example pages may share the /auth prefix with the HTTP API.
    const path = req.url?.split("?", 1)[0]
    const page =
      example &&
      req.method === "GET" &&
      (path === "/auth/sign-in" ||
        path === "/auth/sign-up" ||
        path === "/settings/account" ||
        path === "/settings/security" ||
        path === "/settings/organizations" ||
        path === "/admin/users" ||
        /^\/organization\/@?[a-zA-Z0-9_-]+\/(settings|people|roles)$/.test(path ?? ""))
    if (page && !document) return next()
    if (document && req.method === "GET" && (page || path === "/" || path === "/index.html")) {
      res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          ...(language === "auto" ? { Vary: "Accept-Language" } : {}),
          "Cache-Control": "no-store",
        })
        .end(document(req.headers["accept-language"]))
      return
    }
    if (!req.url || !String.startsWith(req.url, "/auth/")) return next()
    res.setHeader("Cache-Control", "no-store")
    dispatch(req, origin, handle).pipe(
      Effect.flatMap((response) =>
        Effect.tryPromise({
          try: () => response.arrayBuffer(),
          catch: () => 500,
        }).pipe(Effect.map((bytes) => ({ response, bytes }))),
      ),
      Effect.match({
        onFailure: (status) => res.writeHead(status).end(),
        onSuccess: ({ response, bytes }) => {
          response.headers.forEach((value, name) => {
            if (name !== "set-cookie") res.setHeader(name, value)
          })
          const cookies = response.headers.getSetCookie()
          if (cookies.length > 0) res.setHeader("set-cookie", cookies)
          res.writeHead(response.status).end(Buffer.from(bytes))
        },
      }),
      Effect.runFork,
    )
  }
}
