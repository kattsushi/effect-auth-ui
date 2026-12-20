import { Password } from "@yielded/auth"
import { makeAccountServer } from "../auth/account/server.ts"
import { profile } from "../profile.ts"

export const { account, sessions } = makeAccountServer(profile, {
  // Yielded requires reset configuration but our contract exposes no reset operation.
  reset: Password.resetLink({ url: "https://localhost/disabled" }),
})
