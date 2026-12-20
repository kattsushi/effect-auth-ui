import { makeProfile, fields } from "../../../registry/ui/effect-auth-ui/account/profile.ts"
import { makeAccountServer, verifyExistingEmail } from "../../../registry/server/account/server.ts"
import { expect, it } from "@effect/vitest"
import { Http, Password } from "@yielded/auth"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"

it("binds the shared contract to Yielded without installing a server or adding reset actions", () => {
  const profile = makeProfile("app", fields)
  const { account, sessions } = makeAccountServer(profile, {
    reset: Password.resetLink({ url: "https://example.test/reset" }),
  })
  const verification = verifyExistingEmail(account.sessions, {
    policy: sessions.policy,
    email: (claims) => claims.email,
  })
  expect(account.contract).toBe(profile.AuthApi)
  expect(account.contract.actions.register.route.operation.replay).toBe("idempotent")
  expect(Layer.isLayer(verification)).toBe(true)
  expect(Layer.isLayer(Http.make(account, { origin: "https://example.test" }).routes())).toBe(true)
  expect(Object.keys(profile.AuthApi.actions).some((key) => /reset/iu.test(key))).toBe(false)
})

it("keeps custom registration fields out of session claims", () => {
  const profile = makeProfile("custom", {
    registration: Schema.Struct({ company: Schema.NonEmptyString }),
    claims: Schema.Struct({ contact: fields.claims.fields.email }),
  })
  const { account, sessions } = makeAccountServer(profile, {
    reset: Password.resetLink({ url: "https://example.test/reset" }),
  })
  const verification = verifyExistingEmail(account.sessions, {
    policy: sessions.policy,
    email: (claims) => {
      // @ts-expect-error Registration data is not part of the trusted session.
      void claims.company
      return claims.contact
    },
  })
  expect(Layer.isLayer(verification)).toBe(true)
})
