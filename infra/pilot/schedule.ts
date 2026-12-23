export function schedule(value: string, now: number) {
  const at = new Date(value)
  const delay = at.getTime() - now
  if (
    !Number.isFinite(delay) ||
    at.toISOString() !== value ||
    at.getTime() % 60000 !== 0 ||
    delay < 20 * 60000 ||
    delay > 24 * 3600000
  )
    throw new Error("Use a UTC minute between 20 minutes and 24 hours from now")
  return [at.getUTCMinutes(), at.getUTCHours(), at.getUTCDate(), at.getUTCMonth() + 1, "*"].join(
    " ",
  )
}
