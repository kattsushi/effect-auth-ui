import stylex from "@stylexjs/unplugin/vite"
import * as HtmlServerVite from "effect/ui/html/HtmlServerVite"
import { defineConfig } from "vite"
// @ts-expect-error The shared build hook is plain JavaScript.
import { noticePlugin } from "../../scripts/build-notices.mjs"

export default defineConfig(async ({ mode, command }) => ({
  cacheDir: ".cache/vite",
  plugins: [
    mode === "inspect-ui" &&
      (await import("@effect/ui-devtools/node")).DevToolsVite.plugin({
        port: Number(process.env["EAU_INSPECT_PORT"] ?? 4774),
        keep: 0,
        hot: false,
        dispatch: false,
      }),
    noticePlugin("example-uicontext"),
    command === "build" && HtmlServerVite.plugin({ entry: "/src/server.ts" }),
    stylex({ lightningcssOptions: { targets: {} } }),
  ],
  resolve: { dedupe: ["effect"] },
}))
