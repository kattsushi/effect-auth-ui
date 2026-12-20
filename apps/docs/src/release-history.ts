// Nx emits one level-two heading per version, newest first.
export function historyPages(changelog: string, tags?: string, stableOnly = false) {
  const published = tags === undefined ? undefined : new Set<string>(JSON.parse(tags))
  const sections = changelog.split(/^## (\d+\.\d+\.\d+(?:-beta\.\d+)?)\s*$/gm)
  const entries: { version: string; body: string }[] = []
  for (let i = 1; i < sections.length; i += 2) {
    const version = sections[i]
    if (published && !published.has(`v${version}`)) continue
    if (stableOnly && version.includes("-")) continue
    entries.push({ version, body: sections[i + 1].trim() })
  }
  return entries
}
