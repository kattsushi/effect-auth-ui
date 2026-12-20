import { makeProfile } from "../../../../registry/ui/effect-auth-ui/account/profile.ts"

export const profile = makeProfile("playground")

export const {
  AuthApi,
  Claims,
  Registration,
  RegisterInput,
  RegisterResult,
  validLogin,
  validRegistration,
} = profile
