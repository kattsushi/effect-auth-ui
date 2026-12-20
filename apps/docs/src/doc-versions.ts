export async function archiveLinks(channel?: string, read = fetch): Promise<string[]> {
  if (channel !== "beta") return []
  try {
    const response = await read("/versions.json", { cache: "no-store" })
    if (!response.ok) return []
    const { versions } = await response.json()
    if (!Array.isArray(versions)) return []
    const links = new Set<string>()
    for (const version of versions) {
      if (typeof version === "string" && /^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version)) {
        links.add(`/v/${version}/`)
      }
    }
    return [...links]
  } catch {
    // An offline archive can still navigate back to the latest docs.
    return []
  }
}

// Astro handles assets, search and Starlight slugs. Scope the remaining literal
// paths from MDX, guides, Nova navigation and the landing page's library switch.
export function archiveHtml(html: string, base: string) {
  if (base === "/") return html
  return html.replace(
    /(\s(?:href|src|data-path)=["'])\/(?=#components|(?:components|effectcn|reference|releases|roadmap|installed)\/)/g,
    (_, attr) => attr + base,
  )
}
