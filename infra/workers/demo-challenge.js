// Hosted document only. Never replace the installed client or global fetch.
const sitekey = document.currentScript.getAttribute("data-sitekey")
let loading
let attempt = 0
function load() {
  return (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script")
    // Dynamically inserted scripts cannot use turnstile.ready().
    const callback = `eauTurnstileLoaded${++attempt}`
    const timer = setTimeout(failed, 15000)
    function cleanup() {
      clearTimeout(timer)
      delete window[callback]
      script.onerror = null
    }
    function failed() {
      cleanup()
      script.remove()
      loading = undefined
      reject()
    }
    window[callback] = () => {
      if (typeof window.turnstile?.render !== "function") return failed()
      cleanup()
      resolve(window.turnstile)
    }
    script.src = `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=${callback}`
    script.onerror = failed
    document.head.append(script)
  }))
}
let active = false
let approved
window.addEventListener(
  "submit",
  (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || !form.querySelector("#password") || form === approved)
      return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (active) return
    active = true
    const action = form.querySelector("#displayName") ? "register" : "login"
    const dialog = document.createElement("dialog")
    const box = document.createElement("div")
    const close = document.createElement("button")
    const es = document.documentElement.lang.startsWith("es")
    box.textContent = es ? "Cargando verificación…" : "Loading verification…"
    close.textContent = es ? "Cancelar" : "Cancel"
    close.onclick = () => dialog.close()
    dialog.setAttribute("aria-label", es ? "Verificación de seguridad" : "Security check")
    dialog.append(box, close)
    document.body.append(dialog)
    let widget
    let failed = false
    const timeout = setTimeout(fail, 120000)
    dialog.onclose = () => {
      clearTimeout(timeout)
      if (widget !== undefined) window.turnstile.remove(widget)
      active = false
      dialog.remove()
    }
    function fail() {
      if (!dialog.open) return
      failed = true
      box.textContent = es
        ? "No se pudo verificar. Intentá de nuevo."
        : "Verification failed. Please try again."
    }
    dialog.showModal()
    load()
      .then((api) => {
        if (!dialog.open || failed) return
        box.textContent = ""
        widget = api.render(box, {
          sitekey,
          action,
          "error-callback": fail,
          "expired-callback": fail,
          callback(token) {
            if (
              !dialog.open ||
              failed ||
              !form.isConnected ||
              !/^[a-zA-Z0-9._-]{1,2048}$/.test(token)
            )
              return fail()
            document.cookie = `__Host-eau-challenge=${token}; Path=/; Secure; SameSite=Strict; Max-Age=30`
            dialog.close()
            approved = form
            try {
              form.requestSubmit()
            } finally {
              approved = undefined
            }
          },
        })
      })
      .catch(fail)
  },
  true,
)
