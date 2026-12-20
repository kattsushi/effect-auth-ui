import { examples } from "../src/preview.ts"
import { localizedAccount } from "../localized-account.mjs"

for (const [name, { host, port }] of Object.entries(examples))
  localizedAccount(host, port + 50, name)
