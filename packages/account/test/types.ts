import * as Authorization from "@effect-auth-ui/core/Authorization"
import { Auth, AuthContract, Password, Sessions } from "@yielded/auth"
import type { SubjectId } from "@effect-auth-ui/core/Identity"
import type { SubjectId as SessionSubjectId } from "@yielded/auth/Schema"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const contract = AuthContract.make("consumer", {
  claims: Schema.Struct({}),
  actions: (sessions) => ({
    signIn: AuthContract.passwordSignIn(sessions, { strategy: "password" }),
  }),
})
const Account = Auth.make(contract, {
  sessions: Sessions.stateful(),
  strategies: { password: Password.make({}) },
})

export const checkSession = (permission: Authorization.Permission) =>
  Effect.gen(function* () {
    const account = yield* Account
    const session = yield* account.requireSession
    return yield* Authorization.requirePermission(session.subjectId, permission)
  })

export const sessionSubject = (id: SubjectId): SessionSubjectId => id
