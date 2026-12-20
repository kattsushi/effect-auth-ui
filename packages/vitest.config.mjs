// Resolve caches from the package running Vitest, never from a linked dependency tree.
export default {
  cacheDir: ".cache/vite",
  test: { fsModuleCachePath: ".cache/vitest" },
}
