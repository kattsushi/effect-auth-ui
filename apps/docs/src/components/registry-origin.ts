const provisional = "https://effect-auth-ui.dev/r/"

export function registryExample(value: string, origin: string, base = "/") {
  const host = /^https:\/\/(?:[a-z0-9-]+\.)+workers\.dev$/.test(origin)
    ? origin
    : "https://effect-auth-ui.dev"
  return value.replaceAll(provisional, `${host}${base}r/`)
}

export function applyRegistryOrigin() {
  const base = registryExample(provisional, location.origin, import.meta.env.BASE_URL)
  if (base === provisional) return

  for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href^="${provisional}"]`)) {
    link.href = link.href.replace(provisional, base)
  }

  // Expressive Code copies data-code, not the highlighted text. Keep both in sync
  // without replacing the spans or the copy button's event listeners.
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    `.expressive-code button[data-code*="${provisional}"]`,
  )) {
    const code = button.closest(".expressive-code")?.querySelector("pre code")
    if (!code) continue
    button.dataset.code = button.dataset.code!.replaceAll(provisional, base)
    const nodes = document.createTreeWalker(code, NodeFilter.SHOW_TEXT)
    while (nodes.nextNode()) {
      const text = nodes.currentNode as Text
      if (text.data.includes(provisional)) text.data = text.data.replaceAll(provisional, base)
    }
  }
}
