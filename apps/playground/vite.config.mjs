import { noticePlugin } from "../../scripts/build-notices.mjs"
import stylex from "@stylexjs/unplugin/vite"
import { defineConfig } from "vite"

export default defineConfig({
  cacheDir: ".cache/vite",
  plugins: [stylex(), noticePlugin("playground")],
})
