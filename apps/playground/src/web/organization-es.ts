import { organizationEs as messages } from "../../../../registry/ui/effect-auth-ui/organizations/organization-es.ts"

export const organizationEs = {
  ...messages,
  host: { ...messages.host, demo: "Usa solo datos ficticios.", back: "Volver a la cuenta" },
}
