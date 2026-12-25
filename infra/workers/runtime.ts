import { createHmac, randomBytes } from "node:crypto"
import type { DurableObjectState, RateLimit } from "@cloudflare/workers-types"
import { SqliteClient } from "@effect/sql-sqlite-do"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { hasPreviewAccess } from "../example-previews/index.mjs"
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

export function runtime(app: "effectcn" | "uicontext", api: typeof portableApi) {
  const settings = (env: Env) =>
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
  function open(ctx: DurableObjectState, env: Env) {
    const policy = settings(env)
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
    const handler = api(`https://${env.HOST}`, SqliteClient.layer({ storage }), keys)
    return { reserve, ...handler }
  }
  // No RPC methods: the namespace is reachable only through this Worker's binding.
  class Sandbox {
    private readonly ctx: DurableObjectState
    private readonly env: Env
    private current?: ReturnType<typeof open>
    constructor(ctx: DurableObjectState, env: Env) {
      this.ctx = ctx
      this.env = env
    }
    async fetch(request: Request) {
      return this.ctx.blockConcurrencyWhile(async () => {
        const { storage } = this.ctx
        const now = Date.now()
        let expiry = await storage.get<number>("expires")
        if (expiry !== undefined && now >= expiry) {
          await this.clear()
          expiry = undefined
        }
        if (expiry === undefined) {
          expiry = now + settings(this.env).retentionDays * 86400000
          await storage.setAlarm(expiry)
          await storage.put("expires", expiry)
        }
        const state = (this.current ??= open(this.ctx, this.env))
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
      await this.current?.dispose()
      delete this.current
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
        const url = new URL(request.url),
          host = env.HOST
        const policy = settings(env)
        if (
          (policy.requireAccess && !hasPreviewAccess(request, host, policy.worker.preview)) ||
          !host ||
          (request.headers.has("host") && request.headers.get("host") !== host) ||
          url.origin !== `https://${host}` ||
          (policy.worker.domain && policy.worker.domain !== host)
        )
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
            createHmac("sha256", env.IP_SALT).update(`${host}:${ip}`).digest("hex"),
          edge: async (key) => (await env.THROTTLE.limit({ key })).success,
          verify: (token) =>
            env.TURNSTILE_SECRET
              ? siteverify(env.TURNSTILE_SECRET, token)
              : Promise.reject(new Error("missing verifier")),
          forward: (request) => env.DB.getByName(app).fetch(request),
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
