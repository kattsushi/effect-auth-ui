import { createRequire } from "node:module"

const { chromium } = createRequire(new URL("../apps/playground/package.json", import.meta.url))(
  "@playwright/test",
)

// Playwright reports missing host libraries itself, or includes the Linux loader error.
const missingLibrary =
  /error while loading shared libraries: [^:\n]+: cannot open shared object file: No such file or directory/

let browser
try {
  browser = await chromium.launch()
  await browser.close()
} catch (error) {
  const message = error.message
  if (
    !browser &&
    (message.includes("Host system is missing dependencies to run browsers.") ||
      missingLibrary.test(message))
  ) {
    console.error("Chromium needs system libraries.")
    process.exitCode = 42
  } else {
    console.error(message)
    process.exitCode = 1
  }
}
