const deny = () => new Response(null, { status: 403, headers: { "cache-control": "no-store" } })

export function protect(worker, assets) {
  return {
    async fetch(request, env, ctx) {
      if (!env.HOST || new URL(request.url).origin !== "https://" + env.HOST) return deny()
      // Only the native Worker context comes from Cloudflare Access.
      try {
        if (!ctx.access?.aud || !(await ctx.access.getIdentity())?.email) return deny()
      } catch {
        return deny()
      }
      const headers = new Headers()
      for (const key of [
        "origin",
        "content-type",
        "x-effect-auth-csrf",
        "cf-connecting-ip",
        "host",
      ]) {
        const value = request.headers.get(key)
        if (value !== null) headers.set(key, value)
      }
      const cookies = (request.headers.get("cookie") ?? "")
        .split(/;\s*/)
        .filter((c) => !/^CF_Authorization=/i.test(c.trim()))
      if (cookies.length) headers.set("cookie", cookies.join("; "))
      return worker.fetch(new Request(request, { headers }), { ...env, ASSETS: assets })
    },
  }
}
