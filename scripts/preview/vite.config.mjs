import { defineConfig } from "vite"

export default defineConfig(async ({ mode }) => {
  const ui = mode === "uicontext"
  const { default: plugin } = ui
    ? await import("@stylexjs/unplugin/vite")
    : await import("@tailwindcss/vite")
  return {
    cacheDir: ".cache",
    base: "./",
    plugins: [ui ? plugin({ lightningcssOptions: { targets: {} } }) : plugin()],
  }
})
