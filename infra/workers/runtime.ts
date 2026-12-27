import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import type { DurableObjectState, RateLimit } from "@cloudflare/workers-types"
import { SqliteClient } from "@effect/sql-sqlite-do"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { hasPreviewAccess, previewTargets } from "../example-previews/index.mjs"
import { demoPlan } from "../demo/config.ts"
import { gateway, siteverify } from "../demo/gateway.ts"
import { makeQuota } from "../demo/policy.ts"
import type { portableApi } from "../../apps/example-effectcn/src/backend/portable.ts"

type Binding = { fetch(request: Request): Promise<Response> }
interface Env {
  readonly DB: { getByName(name: string): Binding }
  readonly ASSETS: Binding
  readonly HOST: string
  readonly STAGE: string
  readonly EAU_DEMO_POLICY?: string
  readonly THROTTLE: RateLimit
  readonly TURNSTILE_SECRET: string
  readonly SITE_KEY: string
  readonly IP_SALT: string
}
const deny = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } })
const page =
  /^\/(?:index\.html|auth\/sign-(?:in|up)|settings\/(?:account|security|organizations)|admin\/users|organization\/@?[a-zA-Z0-9_-]+\/(?:settings|people|roles))?$/
const asset =
  /^\/(?:LICENSE|THIRD_PARTY_NOTICES\.txt|demo-challenge\.js|assets\/[a-zA-Z0-9_-]+\.(?:js|css|woff2|svg|png))$/

type App = "effectcn" | "uicontext"
type Site = { app: App; api: typeof portableApi; publicPreview?: true }

// Only the dedicated trusted entrypoint opts in, never a binding or request.
export function publicUiContextPreview(api: typeof portableApi) {
  return compose("uicontext", [{ app: "uicontext", api, publicPreview: true }])
}

export function runtime(app: App, api: typeof portableApi) {
  return compose(app, [{ app, api }])
}

export function sharedRuntime(apis: Record<App, typeof portableApi>) {
  return compose("shared", [
    { app: "effectcn", api: apis.effectcn },
    { app: "uicontext", api: apis.uicontext },
  ])
}

// Stateful session credentials are otherwise portable across both SQL clients.
// Authenticate the entire name=value pair before exposing it to either API.
function bindCookies(api: ReturnType<typeof portableApi>, secret: string) {
  const sign = (pair: string) => createHmac("sha256", secret).update(pair).digest("base64url")
  return {
    dispose: api.dispose,
    async handler(request: Request) {
      const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/).flatMap((entry) => {
        const split = entry.lastIndexOf(".")
        const pair = entry.slice(0, split)
        const tag = entry.slice(split + 1)
        if (split <= 0 || !/^[\w-]{43}$/.test(tag)) return []
        return timingSafeEqual(Buffer.from(sign(pair)), Buffer.from(tag)) ? [pair] : []
      })
      request.headers.set("cookie", cookies.join("; "))
      const response = await api.handler(request)
      const result = new Response(response.body, response)
      result.headers.delete("set-cookie")
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0]!
        result.headers.append("set-cookie", `${pair}.${sign(pair)}${cookie.slice(pair.length)}`)
      }
      return result
    },
  }
}

function compose(owner: App | "shared", sites: Site[]) {
  const shared = owner === "shared"
  const settings = (env: Env, app: App) =>
    Effect.runSync(
      demoPlan(env.STAGE, app).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromUnknown(
            env.EAU_DEMO_POLICY === undefined ? {} : { EAU_DEMO_POLICY: env.EAU_DEMO_POLICY },
          ),
        ),
      ),
    )
  function resolve(request: Request, env: Env) {
    if (shared && env.STAGE !== "main") return
    const url = new URL(request.url)
    for (const site of sites) {
      let storageKey: string = owner
      if (site.publicPreview) {
        try {
          const label = env.HOST.split(".")[1] ?? ""
          const target = previewTargets(env.STAGE, label).find((item) => item.example === site.app)
          if (!target || target.host !== env.HOST) return
          storageKey = target.storageKey
        } catch {
          return
        }
      }
      const plan = settings(env, site.app)
      const policy = site.publicPreview ? { ...plan, requireAccess: false } : plan
      const host = shared ? policy.worker.domain : env.HOST
      if (!host || url.origin !== `https://${host}`) continue
      if (request.headers.has("host") && request.headers.get("host") !== host) return
      if (policy.worker.domain && policy.worker.domain !== host) return
      if (shared && request.headers.has("origin") && request.headers.get("origin") !== url.origin)
        return
      return { ...site, host, policy, storageKey }
    }
    return undefined
  }
  type Route = NonNullable<ReturnType<typeof resolve>>
  function open(ctx: DurableObjectState, { policy, host, api }: Route) {
    const storage = ctx.storage
    const reserve = makeQuota(policy, storage)
    const material = (purpose: string) => {
      storage.sql.exec(
        "INSERT OR IGNORE INTO demo_keys VALUES (?,?)",
        purpose,
        randomBytes(32).toString("base64url"),
      )
      return Redacted.make(
        storage.sql
          .exec<{ material: string }>("SELECT material FROM demo_keys WHERE purpose=?", purpose)
          .one().material,
      )
    }
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS demo_keys (purpose TEXT PRIMARY KEY, material TEXT NOT NULL)",
    )
    const keys = storage.transactionSync(() => ({
      binding: material("binding"),
      proof: material("proof"),
    }))
    const handler = api(`https://${host}`, SqliteClient.layer({ storage }), keys)
    const scoped = shared
      ? bindCookies(handler, Redacted.value(material(`cookie:${host}`)))
      : handler
    return { reserve, ...scoped }
  }
  // No RPC methods: the namespace is reachable only through this Worker's binding.
  class Sandbox {
    private readonly ctx: DurableObjectState
    private readonly env: Env
    private readonly current = new Map<string, ReturnType<typeof open>>()
    constructor(ctx: DurableObjectState, env: Env) {
      this.ctx = ctx
      this.env = env
    }
    async fetch(request: Request) {
      return this.ctx.blockConcurrencyWhile(async () => {
        const route = resolve(request, this.env)
        if (!route) return deny(403)
        const { storage } = this.ctx
        const now = Date.now()
        let expiry = await storage.get<number>("expires")
        if (expiry !== undefined && now >= expiry) {
          await this.clear()
          expiry = undefined
        }
        if (expiry === undefined) {
          expiry = now + route.policy.retentionDays * 86400000
          await storage.setAlarm(expiry)
          await storage.put("expires", expiry)
        }
        let state = this.current.get(route.host)
        if (!state) {
          state = open(this.ctx, route)
          this.current.set(route.host, state)
        }
        const path = new URL(request.url).pathname
        if (path === "/auth/register" || path === "/auth/passwordSignIn") {
          const key = request.headers.get("x-demo-key")
          if (!key || !/^[a-f0-9]{64}$/.test(key)) return deny(403)
          if (
            !state.reserve(
              path === "/auth/register" ? "register" : "login",
              key,
              Math.floor(now / 1000),
            )
          )
            return deny(429)
        }
        const headers = new Headers(request.headers)
        headers.delete("x-demo-key")
        return state.handler(new Request(request, { headers }))
      })
    }
    private async clear() {
      for (const state of this.current.values()) await state.dispose()
      this.current.clear()
      await this.ctx.storage.deleteAll()
    }
    async alarm() {
      await this.ctx.blockConcurrencyWhile(async () => {
        const expiry = await this.ctx.storage.get<number>("expires")
        if (expiry === undefined || expiry <= Date.now()) await this.clear()
        else await this.ctx.storage.setAlarm(expiry)
      })
    }
  }
  const worker = {
    async fetch(request: Request, env: Env) {
      try {
        const url = new URL(request.url)
        const route = resolve(request, env)
        if (!route) return deny(403)
        const { host, policy } = route
        if (policy.requireAccess && !hasPreviewAccess(request, host, policy.worker.preview))
          return deny(403)
        if (request.method === "GET" && asset.test(url.pathname))
          return await env.ASSETS.fetch(request)
        if (request.method === "GET" && page.test(url.pathname)) {
          if (!/^[a-zA-Z0-9_-]{1,100}$/.test(env.SITE_KEY ?? "")) return deny(503)
          const index = await env.ASSETS.fetch(new Request(url.origin + "/index.html"))
          if (!index.ok) return deny(503)
          const template = await index.text()
          if (!template.includes("</head>")) return deny(503)
          const localized = template.replace(
            '<html lang="en">',
            '<html lang="en" data-browser-locale>',
          )
          const html = localized.replace(
            "</head>",
            `<script defer src="/demo-challenge.js" data-sitekey="${env.SITE_KEY}"></script></head>`,
          )
          return new Response(html, {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "no-store",
              "x-frame-options": "DENY",
              "x-robots-tag": "noindex",
            },
          })
        }
        if (!url.pathname.startsWith("/auth/")) return deny(404)
        if (!env.IP_SALT || env.IP_SALT.length < 32) return deny(503)
        // The preview gate already created a mutable, sanitized request. Keep
        // its identity through gateway verification; never mark a clone.
        const headers = policy.requireAccess ? request.headers : new Headers(request.headers)
        const cookies = (headers.get("cookie") ?? "").split(/;\s*/)
        const token = cookies
          .find((c) => c.startsWith("__Host-eau-challenge="))
          ?.slice("__Host-eau-challenge=".length)
        if (token && (url.pathname === "/auth/register" || url.pathname === "/auth/passwordSignIn"))
          headers.set("x-demo-turnstile", token)
        headers.set(
          "cookie",
          cookies.filter((c) => !c.startsWith("__Host-eau-challenge=")).join("; "),
        )
        const input = policy.requireAccess ? request : new Request(request, { headers })
        const response = await gateway(input, {
          policy,
          host,
          ipKey: async (ip) =>
            createHmac("sha256", env.IP_SALT)
              .update(`${shared ? owner : host}:${ip}`)
              .digest("hex"),
          edge: async (key) => (await env.THROTTLE.limit({ key })).success,
          verify: (token) =>
            env.TURNSTILE_SECRET
              ? siteverify(env.TURNSTILE_SECRET, token)
              : Promise.reject(new Error("missing verifier")),
          forward: (request) => env.DB.getByName(route.storageKey).fetch(request),
        })
        const result = new Response(response.body, response)
        result.headers.set("cache-control", "no-store")
        if (token && (url.pathname === "/auth/register" || url.pathname === "/auth/passwordSignIn"))
          result.headers.append(
            "set-cookie",
            "__Host-eau-challenge=; Secure; SameSite=Strict; Path=/; Max-Age=0",
          )
        return result
      } catch {
        return deny(503)
      }
    },
  }
  return { Sandbox, worker }
}
