import { accountEs as messages } from "../../../../registry/ui/effect-auth-ui/account/account-es.ts"

export const accountEs = {
  ...messages,
  host: { ...messages.host, passwordHint: "Usa al menos 15 caracteres para la contraseña." },
}
