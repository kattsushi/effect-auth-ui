import { Client, type Proofs } from "@yielded/auth"
import * as Effect from "effect/Effect"
import { makeProfile } from "./account/profile.ts"

const defaultApi = (namespace: string) => makeProfile(namespace).AuthApi
export type VerificationApi = ReturnType<typeof defaultApi>

export const verificationClient = (api: VerificationApi = defaultApi("account")) =>
  Client.make(api, { baseUrl: window.location.origin })

// This closure belongs to one mounted host. Neither the proof reference nor the
// uncontrolled input passes through a command argument, UI message or model.
export const makeVerification = Effect.fnUntraced(function* (
  client: ReturnType<typeof verificationClient>,
) {
  const { auth } = yield* client
  let sessionId: string | undefined
  let pending:
    | { flowId: string; commandId: string; email: string; reference: Proofs.ProofReference }
    | undefined

  const cancel = () => {
    pending = undefined
    const input = document.getElementById("eau-verification-code")
    if (input instanceof HTMLInputElement) input.value = ""
  }
  const session = Effect.gen(function* () {
    const current = yield* auth.requireSession().pipe(Effect.mapError(() => 401))
    if (sessionId !== undefined && sessionId !== current.sessionId) {
      cancel()
      return yield* Effect.fail(401)
    }
    sessionId = current.sessionId
    return current.claims.email
  })
  const request = (email: string, locale = "en") =>
    Effect.gen(function* () {
      cancel()
      const flowId = crypto.randomUUID()
      const address = { flowId, commandId: crypto.randomUUID(), email }
      yield* auth.beginEmailAddress({ flowId })
      const { reference } = yield* auth.requestEmailVerification({
        ...address,
        requestId: crypto.randomUUID(),
        locale,
      })
      pending = { ...address, reference }
    })
  const complete = Effect.gen(function* () {
    const input = document.getElementById("eau-verification-code")
    if (!(input instanceof HTMLInputElement) || !pending) return false
    const secret = input.value.trim()
    input.value = ""
    if (!secret) return false
    const verified = yield* auth
      .completeEmailVerification({ ...pending, secret })
      .pipe(Effect.isSuccess)
    if (verified) cancel()
    return verified
  })
  return { session, request, complete, cancel }
})
