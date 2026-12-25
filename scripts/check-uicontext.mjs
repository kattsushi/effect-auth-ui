import { matchesPin, sourceNames } from "./account-sources.mjs"

const changed = []
for (const name of sourceNames) {
  const url = `https://uicontext.com/r/${name}.json`
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  if (!matchesPin(name, await response.json())) changed.push(name)
}
if (changed.length) {
  console.error(`UiContext drift: ${changed.join(", ")}`)
  process.exitCode = 1
}
