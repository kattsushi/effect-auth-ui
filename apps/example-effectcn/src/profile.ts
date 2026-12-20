import { makeProfile } from "./ui/auth/account/profile.ts"

// Keep the existing on-disk and HTTP namespace across preview upgrades.
export const namespace = "playground"
export const profile = makeProfile(namespace)
